import { redirect } from "next/navigation";
export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; all?: string }>;
}) {
  const { id } = await params;
  const { view, all } = await searchParams;
  if (view === "review") redirect(`/review/${id}${all === "1" ? "?all=1" : ""}`);
  redirect(`/study-groups/${id}${view === "learned" || view === "settings" ? `?view=${view}` : ""}`);
}
