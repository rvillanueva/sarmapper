import App from "@/components/App";

/**
 * A new search. It opens with the start dialog, unless `?manual` asks to set
 * up the map by hand (or an old `?ipp=` share link brings its own map).
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const intro = !("manual" in params) && !("ipp" in params);
  return <App projectId={null} intro={intro} />;
}
