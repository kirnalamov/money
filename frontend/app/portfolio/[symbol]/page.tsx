"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/auth/protected-route";
import { SecurityView } from "@/components/portfolio/security-view";

export default function SecurityPage() {
  const params = useParams<{ symbol: string }>();
  return (
    <ProtectedRoute>
      <Suspense fallback={null}>
        <SecurityView symbol={params.symbol} />
      </Suspense>
    </ProtectedRoute>
  );
}
