import { HomePage } from "@/components/home/HomePage";
import { firstHome } from "@/lib/server/pages";

export default async function Page() {
  return <HomePage {...await firstHome()} />;
}
