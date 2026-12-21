import { useRouter } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { logOutFn } from "@/lib/auth.functions";
import { useAppData } from "@/lib/queries";

/** The signed-in person's name and a sign-out button. Replaces the old Lovable Auth widget. */
export function AccountControls({
  className = "flex flex-wrap items-center justify-end gap-2",
}: {
  className?: string;
}) {
  const router = useRouter();
  const { name, role } = useAppData();
  const logout = useMutation({
    mutationFn: () => logOutFn(),
    onSuccess: async () => {
      await router.invalidate();
      await router.navigate({ to: "/" });
    },
  });

  return (
    <div className={className}>
      <span className="max-w-48 truncate text-sm font-medium">
        {name} <span className="text-muted-foreground capitalize">({role})</span>
      </span>
      <Button
        variant="outline"
        size="sm"
        className="rounded-full"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Sign out
      </Button>
    </div>
  );
}
