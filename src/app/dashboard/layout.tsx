import type { Metadata } from "next";
import DashboardShell from "./DashboardShell";

/**
 * El panel se arma en el navegador: aquí no se leen cookies ni encabezados, para que sus páginas salgan fijas de la
 * CDN. Con una sola cookie leída aquí, cada visita a cualquier sección ejecuta una función de Vercel (se paga).
 * El manifest de la app instalada (enlace del trabajador o panel) lo pone DashboardShell con <ManifestLink>.
 */
export const metadata: Metadata = {
  title: {
    default: "Dashboard · RemHub",
    template: "%s · Dashboard · RemHub",
  },
};

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell>{children}</DashboardShell>;
}
