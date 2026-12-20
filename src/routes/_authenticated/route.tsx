import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app/shell";

// Gate for every signed-in page. Server functions check the session again themselves.
export const Route = createFileRoute("/_authenticated")({
  beforeLoad: ({ context }) => {
    if (!context.session) throw redirect({ to: "/" });
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
