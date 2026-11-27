import { createFileRoute } from "@tanstack/react-router";
import { PuntoApp } from "@/components/punto-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <PuntoApp />;
}
