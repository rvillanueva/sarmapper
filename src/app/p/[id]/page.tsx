import App from "@/components/App";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <App projectId={id} />;
}
