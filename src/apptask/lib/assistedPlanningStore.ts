import { supabase } from "../../supabaseClient";
import type { PlanningSettings } from "./assistedPlanning";

export async function loadPlanningSettings(): Promise<Record<string, PlanningSettings>> {
  if (!supabase) throw new Error("Archivio pianificazione non configurato.");
  const result: Record<string, PlanningSettings> = {};
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await (supabase as any).from("assisted_planning_settings")
      .select("job_no,settings").order("job_no").range(offset, offset + 999);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { job_no: string; settings: PlanningSettings }[]) result[row.job_no] = row.settings;
    if ((data?.length ?? 0) < 1000) return result;
  }
}

export async function savePlanningSettings(job: string, settings: PlanningSettings) {
  if (!supabase) throw new Error("Archivio pianificazione non configurato.");
  const { error } = await (supabase as any).from("assisted_planning_settings")
    .upsert({ job_no: job, settings, updated_at: new Date().toISOString() }, { onConflict: "job_no" });
  if (error) throw new Error(error.message);
}
