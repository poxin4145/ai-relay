import AdminConsole from './AdminConsole';

export const metadata = {
  title: '管理后台',
  description: 'AI Relay 管理后台',
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminConsole />;
}
