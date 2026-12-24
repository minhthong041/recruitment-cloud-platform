import { Button, Stack } from "@mantine/core";
import { Link } from "react-router";
import { PageHeader } from "../../components/PageHeader.jsx";

export default function AdminPage() {
  return (
    <Stack align="start">
      <PageHeader
        title="Khu vực quản trị"
        description="Quản lý tài khoản, kiểm duyệt tin tuyển dụng và theo dõi thống kê trên JobStream."
      />
      <Button component={Link} to="/admin/stats">Thống kê</Button>
      <Button component={Link} to="/admin/accounts">Quản lý tài khoản</Button>
      <Button component={Link} to="/admin/jobs">Kiểm duyệt tin</Button>
    </Stack>
  );
}
