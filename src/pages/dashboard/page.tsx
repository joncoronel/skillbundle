import { DashboardContent } from "./dashboard-content";
import { DashboardMasthead } from "./dashboard-masthead";

// The same for everyone and cached whole (the route sends
// staticPageCacheHeaders); DashboardContent switches on client auth. The page
// holds no user data, so it can be cached for everyone and paints at once.
// Cold direct loads show the skeleton until Convex connects.

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-20">
      <div className="space-y-10">
        <DashboardMasthead />
        <DashboardContent />
      </div>
    </div>
  );
}
