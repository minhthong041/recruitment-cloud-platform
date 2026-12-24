import {
  ActionIcon,
  AppShell,
  Avatar,
  Burger,
  Button,
  Center,
  Container,
  Drawer,
  Group,
  Indicator,
  Loader,
  Menu,
  NavLink,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconBell,
  IconShield,
  IconBuilding,
  IconCamera,
  IconFileText,
  IconInbox,
  IconLock,
  IconLogout,
  IconSend,
  IconSparkles,
  IconUser,
} from "@tabler/icons-react";
import { Suspense, useEffect, useRef } from "react";
import { Link, Outlet, ScrollRestoration, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { ROLE_LABELS, ROLES } from "../auth/mode.js";
import { BRAND_NAME, BrandMark, BrandWordmark } from "../components/BrandLogo.jsx";
import { useMyAvatar } from "../hooks/useMyAvatar.js";
import { useUnreadCount } from "../hooks/useUnreadCount.js";
import classes from "./AppLayout.module.css";
import { scrollKey } from "../utils/scroll.js";
import { AdminLayout, isAdminPath } from "./AdminLayout.jsx";
import { SiteFooter } from "./SiteFooter.jsx";

// Đứng trước các mục theo vai trò.
const PUBLIC_LINKS = [
  { to: "/", label: "Trang chủ", end: true },
  { to: "/jobs", label: "Việc làm" },
];

// Luôn đứng cuối thanh menu, sau cả các mục theo vai trò.
const ABOUT_LINK = { to: "/about", label: "Về chúng tôi", end: true };

const ROLE_LINKS = {
  [ROLES.CANDIDATE]: [
    { to: "/candidate/profile", label: "Hồ sơ của tôi", icon: IconUser },
    { to: "/candidate/applications", label: "Việc đã nộp", icon: IconSend },
  ],
  [ROLES.EMPLOYER]: [
    { to: "/employer/company", label: "Công ty", icon: IconBuilding },
    { to: "/employer/jobs", label: "Tin tuyển dụng", icon: IconFileText },
    { to: "/employer/applications", label: "Hồ sơ nhận được", icon: IconInbox },
  ],
};

// Menu mở từ avatar: các trang theo vai trò, ứng viên thêm lối tắt tới gợi ý việc làm.
const MENU_LINKS = {
  [ROLES.CANDIDATE]: [
    ...ROLE_LINKS[ROLES.CANDIDATE],
    { to: "/jobs?view=recommended", label: "Gợi ý việc làm", icon: IconSparkles },
  ],
  [ROLES.EMPLOYER]: ROLE_LINKS[ROLES.EMPLOYER],
};

const ADMIN_LINK = { to: "/admin", label: "Quản trị", icon: IconShield };

function useMenuLinks(avatar = false) {
  const { role } = useAuth();
  const links = (avatar ? MENU_LINKS : ROLE_LINKS)[role] ?? [];
  if (avatar) return [...links, ...(role === ROLES.ADMIN ? [ADMIN_LINK] : [])];
  return [...PUBLIC_LINKS, ...links, ...(role === ROLES.ADMIN ? [ADMIN_LINK] : []), ABOUT_LINK];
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
    <Group gap={4} visibleFrom="lg">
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
    <Drawer opened={opened} onClose={onClose} title="Menu" size="xs" hiddenFrom="lg">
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

/** Logo: luôn về trang chủ. aria-label: trên màn rất hẹp chữ logo bị ẩn, link vẫn cần tên. */
function Brand() {
  return (
    <UnstyledButton component={Link} to="/" aria-label={BRAND_NAME}>
      <Group gap={6} wrap="nowrap">
        <BrandMark size={32} />
        {/* Một dòng; chữ nhỏ hơn trên điện thoại để chừa chỗ cho chuông và avatar. */}
        <BrandWordmark fz={{ base: "md", sm: "lg" }} className={classes.brandText} />
      </Group>
    </UnstyledButton>
  );
}

function displayName(user) {
  return user.name ?? user.email ?? "?";
}

function AccountArea({ avatar }) {
  const { isAuthenticated, user, role, logout } = useAuth();
  const inputRef = useRef(null);
  const links = useMenuLinks(true);

  if (!isAuthenticated) {
    return (
      <Group gap="xs" wrap="nowrap">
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
    <Group gap="sm" wrap="nowrap">
      <NotificationBell />
      <Menu position="bottom-end" width={260} withArrow shadow="md">
        <Menu.Target>
          <UnstyledButton aria-label="Tài khoản">
            <Avatar src={avatar.src} color="peacock" radius="xl" size="md">
              {displayName(user).charAt(0).toUpperCase()}
            </Avatar>
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Group gap="sm" p="sm" wrap="nowrap">
            <Avatar src={avatar.src} color="peacock" radius="xl" size="lg">
              {displayName(user).charAt(0).toUpperCase()}
            </Avatar>
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={600} truncate>
                {displayName(user)}
              </Text>
              <Text size="xs" c="dimmed">
                {ROLE_LABELS[role] ?? role}
              </Text>
            </div>
          </Group>
          {avatar.accept && (
            <Menu.Item
              leftSection={<IconCamera size={16} />}
              onClick={() => inputRef.current?.click()}
              disabled={avatar.uploading}
            >
              {avatar.uploading ? "Đang tải ảnh lên…" : "Đổi ảnh đại diện"}
            </Menu.Item>
          )}
          {links.length > 0 && <Menu.Divider />}
          {links.map(({ to, label, icon: Icon }) => (
            <Menu.Item key={to} component={Link} to={to} leftSection={<Icon size={16} />}>
              {label}
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Item component={Link} to="/account/password" leftSection={<IconLock size={16} />}>
            Đổi mật khẩu
          </Menu.Item>
          <Menu.Item leftSection={<IconLogout size={16} />} onClick={logout}>
            Đăng xuất
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {/* Ngoài Menu.Dropdown: menu đóng khi bấm mục, input vẫn còn để nhận file. */}
      {avatar.accept && (
        <input
          ref={inputRef}
          type="file"
          accept={avatar.accept}
          hidden
          data-testid="avatar-input"
          onChange={(event) => {
            avatar.changeAvatar(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
      )}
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

function PageLoader() {
  return (
    <Center py="xl" mih="40vh">
      <Loader aria-label="Đang tải trang" />
    </Center>
  );
}

/**
 * Khung chung của mọi trang: header (logo, menu, chuông, avatar mở menu tài khoản), phần thân và footer.
 * Quản trị viên ở /admin dùng khung riêng (AdminLayout).
 */
export function AppLayout() {
  const [opened, { toggle, close }] = useDisclosure(false);
  const avatar = useMyAvatar();
  const { role } = useAuth();
  const { pathname } = useLocation();
  useRedirectOnSessionExpired();

  if (role === ROLES.ADMIN && isAdminPath(pathname)) {
    return (
      <AdminLayout account={<AccountArea avatar={avatar} />}>
        <ScrollRestoration getKey={scrollKey} />
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </AdminLayout>
    );
  }

  return (
    <AppShell header={{ height: 60 }} bg="gray.0">
      {/* Mở trang mới (ví dụ link ở footer) thì cuộn lên đầu; Quay lại thì về chỗ cũ. */}
      <ScrollRestoration getKey={scrollKey} />
      <AppShell.Header>
        <Container h="100%">
          <Group h="100%" justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
              <Burger opened={opened} onClick={toggle} hiddenFrom="lg" size="sm" aria-label={opened ? "Đóng menu" : "Mở menu"} />
              <Brand />
              <DesktopNav />
            </Group>
            <AccountArea avatar={avatar} />
          </Group>
        </Container>
      </AppShell.Header>

      <MobileNav opened={opened} onClose={close} />

      <AppShell.Main style={{ display: "flex", flexDirection: "column", minHeight: "100dvh" }}>
        <Container py="xl" w="100%">
          {/* Trang được lazy-load (router.jsx): header và footer vẫn hiện trong lúc tải chunk của trang. */}
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </Container>
        <SiteFooter />
      </AppShell.Main>
    </AppShell>
  );
}
