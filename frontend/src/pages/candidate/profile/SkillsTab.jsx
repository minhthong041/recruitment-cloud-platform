import { Button, Group, MultiSelect, NumberInput, Stack, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useEffect, useState } from "react";
import { apiGet, apiPut } from "../../../api/client.js";
import { ErrorState } from "../../../components/ErrorState.jsx";
import { LoadingState } from "../../../components/LoadingState.jsx";
import { useApiData } from "../../../hooks/useApiData.js";

const MAX_SKILLS = 30;

/** Danh mục kỹ năng (Job Service) + kỹ năng của tôi (User Service). PUT thay cả danh sách. */
export function SkillsTab() {
  const { data, error, loading, reload } = useApiData(async (signal) => {
    const [catalog, mine] = await Promise.all([
      apiGet("/api/jobs/skills", { signal }),
      apiGet("/api/users/me/skills", { signal }),
    ]);
    return { catalog, mine };
  });
  // [{ skill_id, years_of_experience }] theo thứ tự người dùng chọn.
  const [items, setItems] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setItems(data.mine.map(({ skill_id, years_of_experience }) => ({ skill_id, years_of_experience })));
  }, [data]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const names = new Map(data.catalog.map((skill) => [skill.id, skill.name]));
  const options = data.catalog.map((skill) => ({ value: String(skill.id), label: skill.name }));

  function handleSelect(values) {
    const years = new Map(items.map((item) => [item.skill_id, item.years_of_experience]));
    setItems(values.map((v) => ({ skill_id: Number(v), years_of_experience: years.get(Number(v)) ?? null })));
  }

  function setYears(skillId, value) {
    setItems((prev) =>
      prev.map((item) =>
        item.skill_id === skillId ? { ...item, years_of_experience: value === "" ? null : Number(value) } : item,
      ),
    );
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await apiPut("/api/users/me/skills", items);
      setItems(saved.map(({ skill_id, years_of_experience }) => ({ skill_id, years_of_experience })));
      notifications.show({ color: "green", message: "Đã lưu kỹ năng." });
    } catch (error) {
      notifications.show({ color: "red", message: error.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack maw={640}>
      <MultiSelect
        label="Kỹ năng"
        description={`Chọn tối đa ${MAX_SKILLS} kỹ năng; dùng để gợi ý việc làm phù hợp.`}
        placeholder="Tìm kỹ năng..."
        data={options}
        value={items.map((item) => String(item.skill_id))}
        onChange={handleSelect}
        maxValues={MAX_SKILLS}
        searchable
        clearable
        nothingFoundMessage="Không có kỹ năng này"
      />

      {items.length > 0 && (
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Kỹ năng</Table.Th>
              <Table.Th w={180}>Số năm kinh nghiệm</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((item) => (
              <Table.Tr key={item.skill_id}>
                <Table.Td>{names.get(item.skill_id) ?? `Kỹ năng #${item.skill_id}`}</Table.Td>
                <Table.Td>
                  <NumberInput
                    aria-label={`Số năm kinh nghiệm ${names.get(item.skill_id) ?? item.skill_id}`}
                    size="xs"
                    min={0}
                    max={60}
                    allowDecimal={false}
                    placeholder="Không bắt buộc"
                    value={item.years_of_experience ?? ""}
                    onChange={(value) => setYears(item.skill_id, value)}
                  />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {items.length === 0 && (
        <Text size="sm" c="dimmed">
          Chưa chọn kỹ năng nào.
        </Text>
      )}

      <Group justify="flex-end">
        <Button onClick={handleSave} loading={saving}>
          Lưu kỹ năng
        </Button>
      </Group>
    </Stack>
  );
}
