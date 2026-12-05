"use client";

import ProtectedRoute from "@/components/auth/protected-route";
import { BondStrategies } from "@/components/bonds/bond-strategies";

export default function BondStrategiesPage() {
  return (
    <ProtectedRoute>
      <BondStrategies />
    </ProtectedRoute>
  );
}
