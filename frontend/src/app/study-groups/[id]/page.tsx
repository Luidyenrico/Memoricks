import GroupCardsScreen from "@/components/GroupCardsScreen";
export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const { view } = await searchParams;
  return <GroupCardsScreen key={id} id={Number(id)} view={view || "active"} />;
}
