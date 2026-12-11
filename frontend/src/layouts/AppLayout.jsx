import {
  ActionIcon,
  AppShell,
  Avatar,
  Burger,
  Button,
  Container,
  Drawer,
  Group,
  Indicator,
  Menu,
  NavLink,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconBell, IconBriefcase2, IconLogout } from "@tabler/icons-react";
import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLE_LABELS, ROLES } from "../auth/mode.js";
import { useUnreadCount } from "../hooks/useUnreadCount.js";

const PUBLIC_LINKS = [{ to: "/jobs", label: "Việc làm" }];
// Đặt cuối menu, sau các mục theo vai trò.
const TRAILING_LINKS = [{ to: "/about", label: "Về chúng tôi", end: true }];

const ROLE_LINKS = {
  [ROLES.CANDIDATE]: [
    { to: "/candidate/profile", label: "Hồ sơ của tôi" },
    { to: "/candidate/applications", label: "Việc đã nộp" },
    { to: "/candidate/recommendations", label: "Gợi ý cho tôi" },
  ],
  [ROLES.EMPLOYER]: [
    { to: "/employer/company", label: "Công ty" },
    { to: "/employer/jobs", label: "Tin tuyển dụng" },
    { to: "/employer/applications", label: "Hồ sơ nhận được" },
  ],
};

function useMenuLinks() {
  const { role } = useAuth();
  return [...PUBLIC_LINKS, ...(ROLE_LINKS[role] ?? []), ...TRAILING_LINKS];
}

/** Mục menu đang mở: khớp đúng đường dẫn (end) hoặc là tiền tố, ví dụ /employer/jobs/new thuộc "Tin tuyển dụng". */
function isActive(pathname, { to, end }) {
  if (end) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

function DesktopNav() {
  const links = useMenuLinks();
  const { pathname } = useLocation();
  return (
    <Group gap={4} visibleFrom="sm">
      {links.map((link) => {
        const active = isActive(pathname, link);
        return (
          <Button
            key={link.to}
            component={Link}
            to={link.to}
            variant={active ? "light" : "subtle"}
            aria-current={active ? "page" : undefined}
            size="sm"
          >
            {link.label}
          </Button>
        );
      })}
    </Group>
  );
}

function MobileNav({ opened, onClose }) {
  const links = useMenuLinks();
  const { pathname } = useLocation();
  return (
    <Drawer opened={opened} onClose={onClose} title="Menu" size="xs" hiddenFrom="sm">
      <Stack gap={4}>
        {links.map((link) => {
          const active = isActive(pathname, link);
          return (
            <NavLink
              key={link.to}
              component={Link}
              to={link.to}
              label={link.label}
              active={active}
              aria-current={active ? "page" : undefined}
              onClick={onClose}
            />
          );
        })}
      </Stack>
    </Drawer>
  );
}

/** Chuông kèm số thông báo chưa đọc (hỏi lại mỗi 30 giây khi tab đang mở). */
function NotificationBell() {
  const count = useUnreadCount(true);
  const label = count > 99 ? "99+" : count;
  return (
    <Indicator label={label} size={16} disabled={count === 0} color="red" offset={4}>
      <ActionIcon
        component={Link}
        to="/notifications"
        variant="subtle"
        size="lg"
        aria-label={count > 0 ? `Thông báo (${count} chưa đọc)` : "Thông báo"}
      >
        <IconBell size={20} stroke={1.5} />
      </ActionIcon>
    </Indicator>
  );
}

function AccountArea() {
  const { isAuthenticated, user, role, logout } = useAuth();

  if (!isAuthenticated) {
    return (
      <Group gap="xs">
        <Button component={Link} to="/login" variant="default" size="sm">
          Đăng nhập
        </Button>
        <Button component={Link} to="/register" size="sm" visibleFrom="xs">
          Đăng ký
        </Button>
      </Group>
    );
  }

  return (
    <Group gap="sm">
      <NotificationBell />
      <Menu position="bottom-end" withArrow>
        <Menu.Target>
          <UnstyledButton aria-label="Tài khoản">
            <Avatar color="peacock" radius="xl" size="md">
              {(user.name ?? user.email ?? "?").charAt(0).toUpperCase()}
            </Avatar>
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>
            <Text size="sm" fw={500}>{user.name ?? user.email}</Text>
            <Text size="xs" c="dimmed">{ROLE_LABELS[role] ?? role}</Text>
          </Menu.Label>
          <Menu.Item leftSection={<IconLogout size={16} />} onClick={logout}>
            Đăng xuất
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}

/** API trả 401 (phiên hết hạn): về /login và nhớ trang đang xem để quay lại sau khi đăng nhập. */
function useRedirectOnSessionExpired() {
  const { sessionExpired, clearSessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!sessionExpired) return;
    clearSessionExpired();
    // id cố định: Mantine không hiện thêm thông báo trùng id đang mở.
    notifications.show({
      id: "session-expired",
      color: "yellow",
      message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.",
    });
    if (location.pathname !== "/login") {
      navigate("/login", { replace: true, state: { from: location } });
    }
  }, [sessionExpired, clearSessionExpired, navigate, location]);
}

/** Khung chung của mọi trang: header (logo, menu theo vai trò, chuông, tài khoản) và phần thân. */
export function AppLayout() {
  const [opened, { toggle, close }] = useDisclosure(false);
  useRedirectOnSessionExpired();

  return (
    <AppShell header={{ height: 60 }} padding="md" bg="gray.0">
      <AppShell.Header>
        <Container h="100%">
          <Group h="100%" justify="space-between" wrap="nowrap">
            <Group gap="md" wrap="nowrap">
              <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" aria-label={opened ? "Đóng menu" : "Mở menu"} />
              <Group component={Link} to="/" gap={6} wrap="nowrap" style={{ textDecoration: "none" }}>
                <IconBriefcase2 size={24} color="var(--mantine-primary-color-filled)" />
                <Text fw={700} c="peacock.7">
                  Recruitment Cloud
                </Text>
              </Group>
              <DesktopNav />
            </Group>
            <AccountArea />
          </Group>
        </Container>
      </AppShell.Header>

      <MobileNav opened={opened} onClose={close} />

      <AppShell.Main>
        <Container py="md">
          <Outlet />
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
