"use client";

import ProtectedRoute from "@/components/auth/protected-route";
import { BondPlanView } from "@/components/bonds/bond-plan-view";

export default function BondPlanPage() {
  return (
    <ProtectedRoute>
      <BondPlanView />
    </ProtectedRoute>
  );
}
