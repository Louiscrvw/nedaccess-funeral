import AdminLayout from '../../components/AdminLayout';
import OperationsDashboard from './OperationsDashboard';

/**
 * Admin-accessible dashboard page — renders the full Operations Dashboard
 * inside the admin layout so it shares the same nav and breadcrumbs.
 */
export default function DashboardPage() {
  return (
    <AdminLayout>
      <OperationsDashboard />
    </AdminLayout>
  );
}
