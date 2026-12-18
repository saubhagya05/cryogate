export type LotStatus =
  | "AWAITING_PHARMACIST_APPROVAL"
  | "AWAITING_SHAKE_TEST"
  | "AWAITING_POOLED_SHAKE_TEST"
  | "DESTROY"
  | "QUARANTINE_HEAT_REVIEW"
  | "RELEASED"
  | "RELEASE_BLOCKED";

export interface RoutePoint {
  name: string;
  lat: number;
  lon: number;
  elevation_m?: number;
  role: "origin" | "hub" | "destination" | string;
}

export interface WeatherPoint extends RoutePoint {
  source?: string;
  hourly?: { ts: string; temp_c: number }[];
  min_c?: number | null;
}

export interface ManifestLot {
  lot_id: string;
  vaccine_code: string;
  doses: number;
  vial_type: string;
}

export interface Preset {
  preset_id: string;
  title: string;
  route: RoutePoint[];
  lots: ManifestLot[];
  modelled: boolean;
}

export interface Window {
  start: string;
  end: string;
  minutes: number;
  extreme_c: number;
}

export interface CedarDecision {
  decision: "ALLOW" | "DENY";
  policies: string[];
  backend: string;
  principal: string;
  errors: string[];
}

export interface ShakeMetrics {
  verdict?: string;
  control_clear?: number;
  test_clear?: number;
  settling_ratio?: number | null;
  turbidity_retention?: number | null;
  contrast?: number;
  annotated_key?: string;
  image_key?: string;
  [k: string]: unknown;
}

export interface Lot {
  lot_id: string;
  vaccine_code: string;
  vaccine: {
    code: string;
    display_name: string;
    freeze_sensitive: boolean;
    freeze_threshold_c: number | null;
    aluminium_adsorbed: boolean;
    cost_per_dose_inr: number;
    threshold_note: string;
    heat_threshold_c: number;
    shake_test_applicable: boolean;
  };
  doses: number;
  vial_type: string;
  value_inr: number;
  min_temp_c: number;
  breach: {
    freeze_breached: boolean;
    heat_breached: boolean;
    freeze_window: Window | null;
    heat_window: Window | null;
  };
  status: LotStatus;
  reason: string;
  shake_test: {
    completed: boolean;
    passed: boolean;
    method: string;
    metrics: ShakeMetrics;
    annotated_url?: string;
  } | null;
  approval: { pharmacist: string; cedar: CedarDecision } | null;
  cedar_preview: CedarDecision;
  reorder: { sns_message_id: string; doses: number; at: number } | null;
  waiting_for: "shake" | "approval" | null;
}

export interface Totals {
  total_doses: number;
  total_value_inr: number;
  value_released_inr: number;
  value_cleared_inr: number;
  value_undecided_inr: number;
  value_destroyed_inr: number;
  doses_released: number;
  doses_cleared: number;
  doses_undecided: number;
  doses_destroyed: number;
}

export interface ActivityEvent {
  id: number;
  at: string;
  type: string;
  label: string;
  detail: string;
}

export interface Activity {
  execution_arn: string;
  status: string;
  started_at: string;
  region: string;
  events: ActivityEvent[];
}

export interface BuilderLot {
  vaccine_code: string;
  doses: number;
  vial_type?: string;
}

export interface BuilderInput {
  route_id: string;
  lots: BuilderLot[];
  low_c?: number;
  below_min?: number;
  csv?: string;
}

export interface Shipment {
  shipment_id: string;
  created_at: number;
  status: string;
  title: string;
  preset_id?: string | null;
  manifest: {
    title: string;
    shipment_ref?: string;
    logger_id?: string;
    modelled?: boolean;
    route: RoutePoint[];
    lots: ManifestLot[];
  };
  execution_arn?: string;
  thermal?: {
    readings: number;
    start: string;
    end: string;
    interval_min: number;
    min_c: number;
    max_c: number;
    mean_c: number;
    mkt_c: number;
    subzero_minutes: number;
    longest_subzero: Window | null;
  };
  totals?: Totals;
  agent_probe?: CedarDecision & { lot_id: string };
  investigator?: {
    provider: string;
    root_cause_en: string;
    root_cause_hi?: string;
    pharmacist_brief_en: string[];
    pharmacist_brief_hi: string[];
    capa_recommendations: string[];
    correlation?: { matched?: { name: string; role: string; ambient_min_c: number } | null };
    weather_sources?: string[];
  } | null;
  lots: Lot[];
  report?: Report | null;
  series: { ts: string; temp_c: number }[] | null;
  weather: WeatherPoint[] | null;
}

export interface ShipmentSummary {
  shipment_id: string;
  created_at: number;
  title: string;
  preset_id?: string | null;
  status: string;
  totals?: Totals;
}

export interface ShakeReading {
  verdict: "PASS" | "FAIL" | string;
  passed?: boolean | null;
  control_cloudiness?: number | null;
  test_cloudiness?: number | null;
  control_clear_fraction?: number | null;
  test_clear_fraction?: number | null;
  settling_ratio?: number | null;
  turbidity_retention?: number | null;
  message?: string;
  annotated_url?: string;
  [k: string]: unknown;
}

export interface Policy {
  id: string;
  text: string;
}

export interface Report {
  key: string;
  sha256: string;
  logger_sha256: string;
  version_id?: string;
  lock_mode?: string;
  retain_until?: string | null;
  generated_at: number;
  final: boolean;
  bytes: number;
  url?: string;
}
