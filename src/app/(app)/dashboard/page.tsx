import { DashboardView } from "@/components/dashboard-view";
import { GettingStarted, SetupGuideButton } from "@/components/getting-started";
import { PageHeader } from "@/components/ui/page";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description="Money in, work on the go, and what needs you today." actions={<SetupGuideButton />} />
      <GettingStarted />
      <DashboardView />
    </div>
  );
}
