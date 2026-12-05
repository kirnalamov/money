"use client";

import ProtectedRoute from "@/components/auth/protected-route";
import { BondScreener } from "@/components/bonds/bond-screener";

export default function BondsPage() {
  return (
    <ProtectedRoute>
      <BondScreener />
    </ProtectedRoute>
  );
}
