"use client";

import { useTranslation } from "react-i18next";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { ProfileCard } from "@/components/profile/profile-card";
import { MotivationalStats } from "@/components/profile/motivational-stats";

export default function ProfilePage() {
  const { t } = useTranslation();

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader title={t("profile.page.title")} subtitle={t("profile.page.subtitle")} />
        <div className="flex flex-wrap items-start gap-5">
          <ProfileCard />
          <MotivationalStats />
        </div>
      </div>
    </ProtectedRoute>
  );
}
