// =====================================================================
//  MOOSE firmware v1.2 — ESP32-C3 SuperMini + ADS1115 + 4 sensor gas
//  Versi TANPA KIPAS: pembersihan dilakukan dengan membuka tutup ruang sensor
//  Library: Adafruit ADS1X15, ArduinoJson (v7)  | Board: ESP32C3 Dev Module
//  Opsional: Adafruit SHT31 (suhu & kelembapan di J2)
// =====================================================================

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Preferences.h>
#include <time.h>
#include <vector>
#include <Adafruit_ADS1X15.h>
#include <ArduinoJson.h>

// ---------------- KONFIGURASI: WAJIB DIUBAH ----------------
const char* WIFI_SSID  = "GANTI_DENGAN_SSID_WIFI";
const char* WIFI_PASS  = "GANTI_DENGAN_PASSWORD_WIFI";
const char* SB_URL     = "GANTI_DENGAN_URL_SUPABASE";   // tanpa garis miring di akhir
const char* SB_KEY     = "GANTI_DENGAN_PUBLISHABLE_KEY";
const char* DEVICE_ID  = "enose-1";
const char* FW_VERSION = "1.4.0";

#define USE_SHT31 0      // 1 jika SHT31 dipasang di J2 (alamat 0x44)
#define USE_PH    0      // 1 jika modul pH dipasang di J4 pin 1 (ADS2 A2)
const float PH_V7 = 2.50, PH_V4 = 3.05;   // tegangan modul di buffer pH 7 dan pH 4 (kalibrasi sendiri)
#define USE_MODEL 0      // 1 setelah moose_model.h dibuat di Tahap 9 (model AI Random Forest)

// ---------------- PIN & RANGKAIAN (sesuai PCB) ----------------
const int PIN_SDA = 6, PIN_SCL = 7, PIN_RELAY = 10, PIN_LED = 8;   // relay J3 tidak dipakai
const float VC = 5.0;
// Urutan sensor: MQ-1 (ADS1 A0), MQ-3 (A1), MQ-9 (A2), MQ-135 (A3).
// RL mengikuti empat kanal pertama PCB; ukur nilai resistor aktual sebelum digunakan.
#define SENSOR_COUNT 4
const float RL[SENSOR_COUNT] = {10000, 200000, 20000, 10000};
float R0[SENSOR_COUNT] = {10000, 200000, 20000, 10000};   // ditimpa hasil kalibrasi

// ---------------- WAKTU ----------------
const uint32_t SEND_MS      = 5000;     // kirim readings pada mode normal
const uint32_t POLL_MS      = 3000;     // cek perintah dari dashboard
const uint32_t HEARTBEAT_MS = 30000;    // update status perangkat
const uint32_t WAIT_MAX     = 900000;   // batas menunggu sampel dimasukkan (15 menit)
const uint32_t SAMPLE_MS    = 180000;   // tahap 2: pengambilan uap
const uint32_t AVG_WINDOW   = 60000;    // rata-rata 60 detik terakhir sampling

// ---------------- PENILAIAN (bobot awal, setel ulang di Tahap 8) ----------------
// Bobot awal setara; belum divalidasi untuk MQ-1/MQ-3/MQ-9/MQ-135.
// Kalibrasikan ulang dengan data sampel pada Tahap 8 sebelum memakai skor.
const float W[SENSOR_COUNT] = {0.25, 0.25, 0.25, 0.25};
const float SKALA = 160.0;
const int BATAS_LAYAK = 70, BATAS_PERHATIAN = 40;

Adafruit_ADS1115 ads1, ads2;
Preferences prefs;
WiFiClientSecure tls;
#if USE_MODEL
#error "Model 6 sensor lama tidak cocok. Latih ulang model khusus 4 fitur sebelum mengaktifkan USE_MODEL."
#endif
#if USE_SHT31
#include <Adafruit_SHT31.h>
Adafruit_SHT31 sht;
#endif

enum Phase { IDLE, WAITING, SAMPLING, ANALYSIS };
Phase phase = IDLE;
bool testMode = false;
const uint32_t TEST_WAIT_MS = 2000;
const uint32_t TEST_SAMPLE_MS = 20000;
const uint32_t TEST_ANALYSIS_MS = 2000;
long measId = -1;
String activeSampleName;
uint32_t phaseStart = 0, lastSend = 0, lastPoll = 0, lastBeat = 0, lastWifi = 0;
double accum[SENSOR_COUNT]; int validN[SENSOR_COUNT] = {0}; int accumN = 0;
int pendingScore = -1;
bool pendingPartial = false;
float ratio[SENSOR_COUNT];
std::vector<String> buffer;             // antrean data saat WiFi putus
const size_t BUFFER_MAX = 120;          // 10 menit data

// ============================ SENSOR ============================
float bacaRs(int i) {
  int16_t raw = ads1.readADC_SingleEnded(i);  // keempat sensor di ADS1 A0-A3
  if (raw <= 0 || raw >= 32767) return NAN;
  float v = ads1.computeVolts(raw);
  if (!isfinite(v) || v <= 0.01f || v >= VC - 0.01f) return NAN;
  return RL[i] * (VC - v) / v;
}

void bacaSemua() {
  for (int i = 0; i < SENSOR_COUNT; i++) {
    float rs = bacaRs(i);
    ratio[i] = isfinite(rs) && isfinite(R0[i]) && R0[i] > 0 ? rs / R0[i] : NAN;
  }
}

int hitungSkor(const float r[SENSOR_COUNT]) {
  float bauBerbobot = 0, bobotValid = 0;
  for (int i = 0; i < SENSOR_COUNT; i++) {
    if (!isfinite(r[i])) continue;
    float d = 1.0 - r[i];
    if (d > 0) bauBerbobot += W[i] * d;
    bobotValid += W[i];
  }
  if (bobotValid <= 0) return -1;
  return constrain((int)round(100.0 - (bauBerbobot / bobotValid) * SKALA), 0, 100);
}

const char* statusDari(int skor) {
  if (skor >= BATAS_LAYAK) return "layak";
  if (skor >= BATAS_PERHATIAN) return "perhatian";
  return "tidak_layak";
}

// ============================ WAKTU ============================
String waktuISO() {
  struct tm t;
  if (!getLocalTime(&t, 50)) return "";
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S+07:00", &t);
  return String(buf);
}

// ============================ SUPABASE ============================
int sb(const char* method, const String& path, const String& body,
       String* resp = nullptr, const char* prefer = "return=minimal") {
  if (WiFi.status() != WL_CONNECTED) return -1;
  HTTPClient http;
  http.setTimeout(8000);
  http.begin(tls, String(SB_URL) + "/rest/v1/" + path);
  http.addHeader("apikey", SB_KEY);
  if (!String(SB_KEY).startsWith("sb_"))                 // key lama (JWT) juga butuh header ini
    http.addHeader("Authorization", String("Bearer ") + SB_KEY);
  http.addHeader("Content-Type", "application/json");
  if (prefer) http.addHeader("Prefer", prefer);
  int code = http.sendRequest(method, body);
  if (resp) *resp = http.getString();
  if (code >= 300 || code < 0) Serial.printf("[HTTP] %s %s -> %d\n", method, path.c_str(), code);
  http.end();
  return code;
}

void ubahFase(const char* nama, bool selesai = false, int skor = -1, const char* catatan = nullptr) {
  if (measId < 0) return;
  JsonDocument d;
  d["phase"] = nama;
  // Skema Supabase belum memiliki kolom notes. Penanda tes berasal dari sample_name.
  String now = waktuISO();
  if (now.length()) d["phase_started_at"] = now;
  if (selesai) {
    if (now.length()) d["finished_at"] = now;
    if (skor >= 0) { d["score"] = skor; d["status"] = statusDari(skor); }
  }
  String body; serializeJson(d, body);
  sb("PATCH", "measurements?id=eq." + String(measId), body);
}

void kirimReading() {
  JsonDocument d;
  d["device_id"] = DEVICE_ID;
  String now = waktuISO();
  if (now.length()) d["created_at"] = now;
  if (phase == SAMPLING) d["measurement_id"] = measId;
  const char* kol[SENSOR_COUNT] = {"s1", "s2", "s3", "s4"};
  for (int i = 0; i < SENSOR_COUNT; i++) {
    if (isfinite(ratio[i])) d[kol[i]] = serialized(String(ratio[i], 3));
    else d[kol[i]] = nullptr;
  }
#if USE_SHT31
  float t = sht.readTemperature(), h = sht.readHumidity();
  if (!isnan(t)) d["temperature"] = serialized(String(t, 1));
  if (!isnan(h)) d["humidity"] = serialized(String(h, 1));
#endif
#if USE_PH
  float v = ads2.computeVolts(ads2.readADC_SingleEnded(2));
  d["ph"] = serialized(String(7.0 + (PH_V7 - v) * 3.0 / (PH_V7 - PH_V4), 2));
#endif
  String body; serializeJson(d, body);

  // kirim antrean lama dulu (maks 10 per putaran), lalu data baru
  int terkirim = 0;
  while (!buffer.empty() && terkirim < 10) {
    if (sb("POST", "readings", buffer.front()) != 201) break;
    buffer.erase(buffer.begin()); terkirim++;
  }
  if (sb("POST", "readings", body) != 201) {
    if (buffer.size() >= BUFFER_MAX) buffer.erase(buffer.begin());
    buffer.push_back(body);
    Serial.printf("[ANTREAN] %u data menunggu\n", (unsigned)buffer.size());
  }
}

void heartbeat() {
  JsonDocument d;
  d["id"] = DEVICE_ID;
  d["firmware"] = FW_VERSION;
  d["wifi_rssi"] = WiFi.RSSI();
  d["heater_hours"] = serialized(String(millis() / 3600000.0, 2));
  String now = waktuISO();
  if (now.length()) d["last_seen"] = now;
  for (int i = 0; i < SENSOR_COUNT; i++) d["r0"]["s" + String(i + 1)] = (int)R0[i];
  String body; serializeJson(d, body);
  sb("POST", "devices", body, nullptr, "resolution=merge-duplicates,return=minimal");
}

// ============================ PERINTAH ============================
void kalibrasi() {
  // Tanpa kipas: pastikan tutup ruang sensor terbuka dan tidak ada sampel di dalamnya
  Serial.println("[KALIBRASI] tunggu 60 dtk lalu rata-rata 120 dtk (tutup ruang sensor harus terbuka)");
  delay(60000);
  double sum[SENSOR_COUNT] = {0};
  for (int n = 0; n < 120; n++) { for (int i = 0; i < SENSOR_COUNT; i++) sum[i] += bacaRs(i); delay(1000); }
  prefs.begin("moose4", false);
  for (int i = 0; i < SENSOR_COUNT; i++) {
    R0[i] = sum[i] / 120;
    char key[6]; snprintf(key, sizeof(key), "r0_%d", i);
    prefs.putFloat(key, R0[i]);
  }
  prefs.end();
  heartbeat();
}

void jalankan(const String& tipe, JsonVariant payload) {
  Serial.printf("[PERINTAH] %s\n", tipe.c_str());
  if (tipe == "start_measurement" && phase == IDLE) {
    measId = payload["measurement_id"] | -1L;
    if (measId < 0) return;
    if (payload["test_mode"].is<bool>()) {
      testMode = payload["test_mode"].as<bool>();
      prefs.begin("moose4", false); prefs.putBool("test_mode", testMode); prefs.end();
    }
    activeSampleName = payload["sample_name"] | "Sampel";
    // Tidak menunggu sensor mencapai target Rs/R0. Mode normal langsung
    // menunggu sampel; mode tes akan melanjutkan sampling otomatis.
    phase = WAITING; phaseStart = millis();
    ubahFase("waiting_sample");
  } else if (tipe == "sample_ready" && phase == WAITING) {
    phase = SAMPLING; phaseStart = millis();
    for (int i = 0; i < SENSOR_COUNT; i++) { accum[i] = 0; validN[i] = 0; }
    accumN = 0;
    ubahFase("sampling");                    // sampel sudah di dalam, tutup rapat
  } else if (tipe == "cancel") {
    if (phase != IDLE) ubahFase("cancelled", true);
    phase = IDLE; measId = -1;
  } else if (tipe == "calibrate" && phase == IDLE) {
    kalibrasi();
  } else if (tipe == "restart") {
    delay(500); ESP.restart();
  } else if (tipe == "config" && payload["test_mode"].is<bool>()) {
    testMode = payload["test_mode"].as<bool>();
    prefs.begin("moose4", false); prefs.putBool("test_mode", testMode); prefs.end();
    Serial.printf("[MODE] %s\n", testMode ? "MODE TES" : "NORMAL");
  }
}

void cekPerintah() {
  String resp;
  String path = "commands?device_id=eq." + String(DEVICE_ID) + "&done=eq.false&order=id.asc&limit=5";
  if (sb("GET", path, "", &resp, nullptr) != 200) return;
  JsonDocument doc;
  if (deserializeJson(doc, resp)) return;
  for (JsonObject c : doc.as<JsonArray>()) {
    long id = c["id"];
    String tipe = c["type"].as<String>();
    // tandai selesai dulu supaya perintah tidak dijalankan dua kali (mis. restart)
    sb("PATCH", "commands?id=eq." + String(id), "{\"done\":true}");
    jalankan(tipe, c["payload"]);
  }
}

// ============================ ALUR PENGUKURAN ============================
void selesaikanPengukuran() {
  int skor = pendingScore;
  if (skor < 0) {
    Serial.printf("[HASIL] pengukuran %ld: skor tidak tersedia (pembacaan sensor tidak valid)\n", measId);
    ubahFase("done", true, -1);
  } else {
    if (pendingPartial) {
      const String testPrefix = "[MODE TES] ";
      const String partialPrefix = "[DATA PARSIAL] ";
      bool isTest = activeSampleName.startsWith(testPrefix);
      String cleanName = isTest ? activeSampleName.substring(testPrefix.length()) : activeSampleName;
      if (!cleanName.startsWith(partialPrefix)) {
        JsonDocument mark;
        mark["sample_name"] = isTest ? testPrefix + partialPrefix + cleanName : partialPrefix + cleanName;
        String body; serializeJson(mark, body);
        sb("PATCH", "measurements?id=eq." + String(measId), body);
      }
    }
    Serial.printf("[HASIL] pengukuran %ld skor %d (%s). Keluarkan sampel dan buka tutup.\n",
                  measId, skor, statusDari(skor));
    ubahFase("done", true, skor);
  }
  phase = IDLE; measId = -1;
}

void prosesFase() {
  uint32_t lama = millis() - phaseStart;
  if (phase == WAITING && testMode && lama >= TEST_WAIT_MS) {
    phase = SAMPLING; phaseStart = millis();
    for (int i = 0; i < SENSOR_COUNT; i++) { accum[i] = 0; validN[i] = 0; }
    accumN = 0;
    ubahFase("sampling", false, -1, "MODE TES: pengambilan data sensor tanpa sampel susu");
  } else if (phase == WAITING && lama >= WAIT_MAX) {
    ubahFase("cancelled", true, -1, "Sampel tidak dimasukkan dalam 15 menit");
    phase = IDLE; measId = -1;
  } else if (phase == SAMPLING) {
    uint32_t sampleMs = testMode ? TEST_SAMPLE_MS : SAMPLE_MS;
    uint32_t avgWindow = testMode ? min((uint32_t)5000, sampleMs) : AVG_WINDOW;
    if (lama >= sampleMs - avgWindow) {
      for (int i = 0; i < SENSOR_COUNT; i++) if (isfinite(ratio[i])) { accum[i] += ratio[i]; validN[i]++; }
      accumN++;
    }
    if (lama >= sampleMs) {
      float rata[SENSOR_COUNT];
      int sensorValid = 0;
      for (int i = 0; i < SENSOR_COUNT; i++) {
        rata[i] = validN[i] ? accum[i] / validN[i] : NAN;
        if (isfinite(rata[i])) sensorValid++;
      }
      pendingScore = sensorValid ? hitungSkor(rata) : -1;
      pendingPartial = pendingScore >= 0 && sensorValid < SENSOR_COUNT;
      phase = ANALYSIS; phaseStart = millis();
      ubahFase("analysis");
      if (testMode) return;
      selesaikanPengukuran();
    }
  } else if (phase == ANALYSIS && (!testMode || lama >= TEST_ANALYSIS_MS)) {
      selesaikanPengukuran();
  }
}

// ============================ SETUP & LOOP ============================
void sambungWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("[WiFi] menyambung");
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) { delay(250); Serial.print("."); }
  if (WiFi.status() == WL_CONNECTED) Serial.printf(" OK %s\n", WiFi.localIP().toString().c_str());
  else Serial.println(" gagal, coba lagi nanti");
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  pinMode(PIN_RELAY, OUTPUT); digitalWrite(PIN_RELAY, LOW);
  pinMode(PIN_LED, OUTPUT);   digitalWrite(PIN_LED, HIGH);

  Wire.begin(PIN_SDA, PIN_SCL);
  if (!ads1.begin(0x48)) Serial.println("[ERROR] ADS1115 pada 0x48 tidak terdeteksi, cek wiring I2C");
  ads1.setGain(GAIN_TWOTHIRDS);
  ads2.begin(0x49);  // ADS2 tetap tersedia untuk modul pH opsional di J4
  ads2.setGain(GAIN_TWOTHIRDS);
#if USE_SHT31
  if (!sht.begin(0x44)) Serial.println("[ERROR] SHT31 tidak terdeteksi");
#endif

  prefs.begin("moose4", true);
  testMode = prefs.getBool("test_mode", false);
  for (int i = 0; i < SENSOR_COUNT; i++) {
    char key[6]; snprintf(key, sizeof(key), "r0_%d", i);
    R0[i] = prefs.getFloat(key, R0[i]);
    Serial.printf("R0 s%d = %.0f ohm\n", i + 1, R0[i]);
  }
  prefs.end();

  tls.setInsecure();                         // cukup untuk prototipe
  WiFi.mode(WIFI_STA);
  sambungWiFi();
  configTime(7 * 3600, 0, "pool.ntp.org", "time.google.com");   // WIB
  heartbeat();
}

void loop() {
  uint32_t now = millis();
  if (WiFi.status() != WL_CONNECTED && now - lastWifi >= 15000) { lastWifi = now; sambungWiFi(); }
  digitalWrite(PIN_LED, WiFi.status() == WL_CONNECTED ? HIGH : LOW);   // LED nyala = WiFi putus

  uint32_t sendInterval = testMode ? 1000 : SEND_MS;
  if (now - lastSend >= sendInterval) {
    lastSend = now;
    bacaSemua();
    prosesFase();
    kirimReading();
    Serial.printf("Rs/R0: %s %s %s %s | fase %d%s\n",
                  isfinite(ratio[0]) ? String(ratio[0], 2).c_str() : "N/A",
                  isfinite(ratio[1]) ? String(ratio[1], 2).c_str() : "N/A",
                  isfinite(ratio[2]) ? String(ratio[2], 2).c_str() : "N/A",
                  isfinite(ratio[3]) ? String(ratio[3], 2).c_str() : "N/A", phase, testMode ? " · MODE TES" : "");
  }
  if (now - lastPoll >= POLL_MS) { lastPoll = now; cekPerintah(); }
  if (now - lastBeat >= HEARTBEAT_MS) { lastBeat = now; heartbeat(); }
}
