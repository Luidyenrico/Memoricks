import { request, type Stats } from "./api";

export interface StatisticsItem {
  id: number;
  title: string;
  stats: Stats;
}

export interface StatisticsGroup extends StatisticsItem {
  color: string;
}

export interface StatisticsDay {
  date: string;
  learned: number;
  learned_total: number;
  created: number;
}

export interface StatisticsData {
  summary: Stats;
  groups: StatisticsGroup[];
  distribution: (StatisticsItem & { color: string })[];
  distribution_level: "groups";
  timeline: StatisticsDay[];
  period: { days: number; start: string; end: string };
  learned_without_date: number;
  review_history_available: boolean;
}

export type StatisticsPeriod = number | "all";

export async function fetchStatistics(days: StatisticsPeriod, groupId: string): Promise<StatisticsData> {
  const query = new URLSearchParams({ days: String(days), utc_offset_minutes: String(-new Date().getTimezoneOffset()) });
  if (groupId) query.set("group_id", groupId);
  return request<StatisticsData>(`/study-statistics?${query}`);
}
