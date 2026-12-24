import { Anchor, AppShell, Badge, Burger, Container, Drawer, Group, NavLink, Stack, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconExternalLink, IconFileCheck, IconLayoutDashboard, IconUsers } from "@tabler/icons-react";
import { Link, useLocation } from "react-router";
import { BRAND_NAME, BrandMark, BrandWordmark } from "../components/BrandLogo.jsx";
import { JobStatsProvider, useJobStats } from "../pages/admin/jobStats.jsx";
import classes from "./AdminLayout.module.css";

const LINKS = [
  { to: "/admin", label: "Tổng quan", icon: IconLayoutDashboard },
  { to: "/admin/jobs", label: "Kiểm duyệt tin", icon: IconFileCheck, showPending: true },
  { to: "/admin/accounts", label: "Tài khoản", icon: IconUsers },
];

export function isAdminPath(pathname) {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function AdminNav({ onNavigate }) {
  const { pathname } = useLocation();
  const pending = useJobStats().data?.by_status.Pending ?? 0;
  return (
    <Stack component="nav" aria-label="Quản trị" gap={4}>
      {LINKS.map(({ to, label, icon: Icon, showPending }) => {
        const active = pathname === to;
        return (
          <NavLink
            key={to}
            component={Link}
            to={to}
            label={label}
            leftSection={<Icon size={20} stroke={1.5} aria-hidden />}
            rightSection={showPending && pending > 0 && (
              <Badge color="orange.2" c="orange.9" aria-label={`${pending} tin chờ duyệt`}>{pending}</Badge>
            )}
            active={active}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={classes.link}
          />
        );
      })}
    </Stack>
  );
}

function SiteLink() {
  return (
    <Anchor component={Link} to="/" size="sm" className={classes.siteLink}>
      <IconExternalLink size={18} stroke={1.5} aria-hidden />
      Xem trang tuyển dụng
    </Anchor>
  );
}

/** Khung của khu vực quản trị: menu bên cố định trên máy tính, ngăn kéo trên điện thoại; không có menu công khai và footer. */
export function AdminLayout({ account, children }) {
  const [opened, { toggle, close }] = useDisclosure(false);
  return (
    <JobStatsProvider>
      <AppShell
        layout="alt"
        header={{ height: 60 }}
        navbar={{ width: 248, breakpoint: "md", collapsed: { mobile: true } }}
        bg="gray.0"
      >
        <AppShell.Header px={{ base: "md", md: "xl" }}>
          <Group h="100%" justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap" hiddenFrom="md">
              <Burger opened={opened} onClick={toggle} size="sm" aria-label={opened ? "Đóng menu" : "Mở menu"} />
              <BrandWordmark fz="md" />
            </Group>
            <div />
            {account}
          </Group>
        </AppShell.Header>

        <AppShell.Navbar className={classes.rail} p="md" withBorder={false}>
          <UnstyledButton component={Link} to="/admin" aria-label={`${BRAND_NAME} quản trị`} className={classes.brand}>
            <span className={classes.mark}><BrandMark size={28} /></span>
            <BrandWordmark inverted fz="lg" />
          </UnstyledButton>
          <AdminNav />
          <SiteLink />
        </AppShell.Navbar>

        <Drawer opened={opened} onClose={close} title="Quản trị" size="xs" hiddenFrom="md"
          classNames={{ content: classes.rail, header: classes.drawerHeader, close: classes.drawerClose }}>
          <AdminNav onNavigate={close} />
          <SiteLink />
        </Drawer>

        <AppShell.Main>
          <Container fluid maw={1360} mx={0} px={{ base: "md", md: "xl" }} py="xl">{children}</Container>
        </AppShell.Main>
      </AppShell>
    </JobStatsProvider>
  );
}
