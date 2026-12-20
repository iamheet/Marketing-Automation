import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

type Outcome = { ok: boolean; error?: string };

/** Runs a server action, shows its error or a success note, and refreshes every list. */
export function useAct<I, R extends Outcome>(fn: (opts: { data: I }) => Promise<R>, success?: string | ((result: R) => string)) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => fn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        toast.error(result.error ?? "Something went wrong.");
      } else if (success) {
        toast.success(typeof success === "string" ? success : success(result));
      }
      void queryClient.invalidateQueries();
    },
    onError: (error) => {
      console.error(error);
      toast.error("That did not go through. Try again.");
    },
  });
}
