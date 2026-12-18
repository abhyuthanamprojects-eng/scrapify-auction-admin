import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/customers/$id")({
  beforeLoad: ({ params }) => {
    if (params.id) {
      throw redirect({ to: "/vendors/$id", params: { id: params.id } });
    }
    throw redirect({ to: "/customers" });
  },
  component: () => null,
});
