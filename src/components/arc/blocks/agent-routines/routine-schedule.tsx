"use client";

import SegmentedControl from "../../segmented-control/segmented-control";
import { Select } from "../../select/select";
import { Input } from "../../input/input";
import { cronFor, describeSchedule, splitTime, timeValue, weekDays, type RoutineFrequency, type RoutineSchedule } from "./agent-routines-data";
import styles from "./agent-routines.module.css";

const frequencyOptions: { value: RoutineFrequency; label: string }[] = [
  { value: "hourly", label: "Hourly" },
  { value: "daily", label: "Daily" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Weekly" },
];
const minuteOptions = ["00", "15", "30", "45"];
const dayOptions = [...weekDays.slice(1), weekDays[0]].map(day => ({ value: day.value, label: day.label }));

/**
 * A compact schedule editor: how often, then the time (or the minute past the hour), and the day for weekly routines.
 * Underneath, the schedule in plain words and its cron expression. Changes apply as they are made.
 */
export function ScheduleEditor({ value, onChange, idPrefix, label = "Schedule" }: { value: RoutineSchedule; onChange: (next: RoutineSchedule) => void; idPrefix: string; label?: string }) {
  const { hours, minutes } = splitTime(value.time);
  const minuteValue = String(minutes).padStart(2, "0");
  const minuteList = minuteOptions.includes(minuteValue) ? minuteOptions : [...minuteOptions, minuteValue].sort();
  return (
    <fieldset className={styles.schedule}>
      <legend className={styles.srOnly}>{label}</legend>
      <div className={styles.scheduleRow}>
        <SegmentedControl label="Frequency" options={frequencyOptions} value={value.frequency} className={styles.frequency}
          onValueChange={next => onChange({ ...value, frequency: next as RoutineFrequency, day: next === "weekly" ? value.day ?? 5 : value.day })} />
        <div className={styles.scheduleFields}>
          {value.frequency === "weekly" ? (
            <div className={styles.dayField}>
              <Select label="Day" value={String(value.day ?? 5)} onValueChange={next => onChange({ ...value, day: Number(next) })} options={dayOptions} />
            </div>
          ) : null}
          {value.frequency === "hourly" ? (
            <div className={styles.timeField}>
              <Select label="Minute past the hour" value={minuteValue} onValueChange={next => onChange({ ...value, time: timeValue(hours, Number(next)) })}
                options={minuteList.map(minute => ({ value: minute, label: `:${minute}` }))} />
            </div>
          ) : (
            <div className={styles.timeField}>
              <Input id={`${idPrefix}-time`} label="Time" type="time" value={timeValue(hours, minutes)} required
                onChange={event => { if (event.target.value) onChange({ ...value, time: event.target.value }); }} />
            </div>
          )}
        </div>
      </div>
      <p className={styles.cronLine}>
        <span>{describeSchedule(value)}</span>
        <span aria-hidden="true">·</span>
        <span>Cron <code className={styles.cron}>{cronFor(value)}</code></span>
      </p>
    </fieldset>
  );
}
