import { Badge, Card, Group, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { apiGet } from "../api/client.js";
import { PageHeader } from "../components/PageHeader.jsx";

// Kiểm tra kết nối tới các service qua API Gateway (hoặc Vite proxy). Không có trong menu.
const SERVICES = [
  { name: "User Service", path: "/api/users/health" },
  { name: "Job Service", path: "/api/jobs/health" },
  { name: "Application Service", path: "/api/applications/health" },
  { name: "Recommendation Service", path: "/api/recommendations/health" },
];

export default function StatusPage() {
  const [statuses, setStatuses] = useState({});

  useEffect(() => {
    SERVICES.forEach(({ name, path }) => {
      apiGet(path)
        .then((data) => setStatuses((s) => ({ ...s, [name]: { ok: true, text: data?.status ?? "ok" } })))
        .catch((err) => setStatuses((s) => ({ ...s, [name]: { ok: false, text: err.message } })));
    });
  }, []);

  return (
    <>
      <PageHeader title="Trạng thái hệ thống" description="Kết nối tới từng service qua /api/<tên>/health." />
      <Card withBorder>
        <Stack gap="sm">
          {SERVICES.map(({ name }) => {
            const status = statuses[name];
            return (
              <Group key={name} justify="space-between">
                <Text>{name}</Text>
                {status ? (
                  <Badge color={status.ok ? "green" : "red"} variant="light">
                    {status.text}
                  </Badge>
                ) : (
                  <Badge color="gray" variant="light">
                    đang kiểm tra...
                  </Badge>
                )}
              </Group>
            );
          })}
        </Stack>
      </Card>
    </>
  );
}
