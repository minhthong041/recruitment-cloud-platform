import { ActionIcon, Anchor, Box, Container, Divider, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import {
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandYoutube,
  IconMail,
  IconMapPin,
  IconPhone,
} from "@tabler/icons-react";
import { Link } from "react-router";
import { BrandMark, BrandWordmark } from "../components/BrandLogo.jsx";
import classes from "./SiteFooter.module.css";

const CONTACTS = [
  { icon: IconMail, label: "n23dccn195@student.ptithcm.edu.vn", href: "mailto:n23dccn195@student.ptithcm.edu.vn" },
  { icon: IconPhone, label: "0362 420 105", href: "tel:0362420105" },
  { icon: IconMapPin, label: "97 Man Thiện, Tăng Nhơn Phú, Hồ Chí Minh 70000, Việt Nam" },
];

const COMPANY_LINKS = [
  { label: "Về chúng tôi", to: "/about" },
  { label: "Tin tức" },
  { label: "Cơ hội nghề nghiệp" },
];

const POLICY_LINKS = [
  { label: "Chính sách", to: "/policy" },
  { label: "Bảo mật", to: "/privacy" },
];

const SOCIALS = [
  { icon: IconBrandYoutube, label: "YouTube", href: "https://www.youtube.com" },
  { icon: IconBrandFacebook, label: "Facebook", href: "https://www.facebook.com" },
  { icon: IconBrandInstagram, label: "Instagram", href: "https://www.instagram.com" },
];

/** Mục chưa có trang riêng hiện dạng chữ, không làm link giả. */
function FooterLink({ label, to }) {
  if (!to) return <Text className={classes.link}>{label}</Text>;
  return (
    <Anchor component={Link} to={to} className={classes.link}>
      {label}
    </Anchor>
  );
}

function Column({ title, children }) {
  return (
    <Stack gap="xs">
      <Text fw={700} c="white">
        {title}
      </Text>
      {children}
    </Stack>
  );
}

/** Footer chung của mọi trang: liên hệ, liên kết, mạng xã hội, bản quyền. */
export function SiteFooter() {
  return (
    <Box component="footer" className={classes.footer}>
      <Container py="xl">
        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="xl" className={classes.grid}>
          <Stack gap="sm">
            <Group gap={6} wrap="nowrap">
              {/* Nền trắng: phần xanh đậm của logo không chìm vào nền peacock. */}
              <span className={classes.logoBadge}>
                <BrandMark size={28} />
              </span>
              <BrandWordmark inverted size="lg" />
            </Group>
            <Text size="sm" className={classes.muted}>
              Kết nối ứng viên và nhà tuyển dụng trên nền tảng đám mây.
            </Text>
            <Group gap="xs">
              {SOCIALS.map(({ icon: Icon, label, href }) => (
                <ActionIcon
                  key={label}
                  component="a"
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={label}
                  variant="white"
                  color="peacock"
                  radius="xl"
                  size="lg"
                >
                  <Icon size={18} stroke={1.6} />
                </ActionIcon>
              ))}
            </Group>
          </Stack>

          <Column title="Liên hệ">
            {CONTACTS.map(({ icon: Icon, label, href }) => (
              <Group key={label} gap="xs" wrap="nowrap" align="flex-start">
                <Icon size={18} stroke={1.6} className={classes.icon} />
                {href ? (
                  <Anchor href={href} className={classes.link}>
                    {label}
                  </Anchor>
                ) : (
                  <Text className={classes.link}>{label}</Text>
                )}
              </Group>
            ))}
          </Column>

          <Column title="Về JobStream">
            {COMPANY_LINKS.map((link) => (
              <FooterLink key={link.label} {...link} />
            ))}
          </Column>

          <Column title="Điều khoản">
            {POLICY_LINKS.map((link) => (
              <FooterLink key={link.label} {...link} />
            ))}
          </Column>
        </SimpleGrid>

        <Divider my="lg" color="peacock.6" />
        <Text size="sm" ta="center" className={classes.muted}>
          © {new Date().getFullYear()} JobStream. All rights reserved.
        </Text>
      </Container>
    </Box>
  );
}
