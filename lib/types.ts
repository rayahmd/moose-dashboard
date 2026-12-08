export type SensorKey = "s1" | "s2" | "s3" | "s4" | "s5" | "s6";

export interface Device {
  id: string;
  name: string | null;
  firmware: string | null;
  wifi_rssi: number | null;
  heater_hours: number | null;
  r0: Partial<Record<SensorKey, number>> | null;
  last_seen: string | null;
}

export type Phase = "purge" | "recovery" | "waiting_sample" | "sampling" | "analysis" | "done" | "cancelled";
export type Status = "layak" | "perhatian" | "tidak_layak";

export interface Measurement {
  id: number;
  device_id: string;
  sample_name: string | null;
  milk_type: string | null;
  storage: string | null;
  phase: Phase;
  phase_started_at: string;
  score: number | null;
  status: Status | null;
  shelf_life_hours: number | null;
  started_at: string;
  finished_at: string | null;
}

export interface Reading {
  id: number;
  created_at: string;
  device_id: string;
  measurement_id: number | null;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  s4: number | null;
  s5: number | null;
  s6: number | null;
  temperature: number | null;
  humidity: number | null;
  ph: number | null;
}

export type CommandType =
  | "start_measurement"
  | "sample_ready"
  | "cancel"
  | "calibrate"
  | "restart"
  | "config";

export interface Command {
  id: number;
  created_at: string;
  device_id: string;
  type: CommandType;
  payload: Record<string, unknown> | null;
  done: boolean;
}
