import { Anchor, Box, Paper, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router";

export const CONTACT_EMAIL = "n23dccn195@student.ptithcm.edu.vn";

/**
 * Khung chung của trang Chính sách và Bảo mật: banner màu, các mục đánh số, dòng liên hệ cuối trang.
 * `sections`: [{ title, items: [chuỗi] }].
 */
export function LegalPage({ title, intro, updated, sections }) {
  return (
    <>
      <Box
        p={{ base: "md", sm: "xl" }}
        mb="lg"
        style={{
          borderRadius: "var(--mantine-radius-lg)",
          background: "linear-gradient(135deg, var(--mantine-color-peacock-9), var(--mantine-color-peacock-6))",
        }}
      >
        <Text size="sm" c="peacock.1">
          <Anchor component={Link} to="/" c="peacock.1">
            Trang chủ
          </Anchor>{" "}
          / {title}
        </Text>
        <Title order={1} c="white" mt={4}>
          {title}
        </Title>
        <Text c="peacock.1" mt={4}>
          {intro}
        </Text>
      </Box>

      <Paper withBorder radius="lg" p={{ base: "md", sm: "xl" }}>
        <Stack gap="lg">
          {sections.map((section, index) => (
            <Box component="section" key={section.title}>
              <Title order={2} size="h4" c="peacock.8" mb="xs">
                {index + 1}. {section.title}
              </Title>
              <Stack gap={6}>
                {section.items.map((item) => (
                  <Text key={item} size="sm">
                    {item}
                  </Text>
                ))}
              </Stack>
            </Box>
          ))}

          <Text size="sm" c="dimmed">
            Cập nhật lần cuối: {updated}. Thắc mắc xin gửi về{" "}
            <Anchor href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</Anchor>.
          </Text>
        </Stack>
      </Paper>
    </>
  );
}
