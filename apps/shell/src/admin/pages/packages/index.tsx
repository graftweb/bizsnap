import { Route, Routes } from "react-router";
import { PackageDetailPage } from "./Detail";
import { InstallPage } from "./Install";
import { JobPage } from "./Job";
import { PackagesListPage } from "./List";

/** /admin/packages: the list, a package, the plan of an install or upgrade, and a job's progress. */
export function PackagesPage() {
  return (
    <Routes>
      <Route index element={<PackagesListPage />} />
      <Route path=":id" element={<PackageDetailPage />} />
      <Route path=":id/install" element={<InstallPage />} />
      <Route path=":id/jobs/:job" element={<JobPage />} />
    </Routes>
  );
}
