import { Button, Group, Menu, NumberInput, Popover, Select, Stack, Text } from "@mantine/core";
import { IconCheck, IconChevronDown } from "@tabler/icons-react";
import { forwardRef, useEffect, useState } from "react";
import { EMPLOYMENT_TYPE_LABELS, WORK_MODEL_LABELS } from "../utils/jobs.js";
import { formatSalary } from "../utils/salary.js";

export const DEFAULT_CURRENCY = "VND";
const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const EMPLOYMENT_TYPES = toOptions(EMPLOYMENT_TYPE_LABELS);
// Danh mục hình thức lỗi/chưa tải: dùng nhãn có sẵn để nút vẫn chọn được.
const FALLBACK_WORK_MODELS = toOptions(WORK_MODEL_LABELS);

/** Nút lọc dạng viên thuốc; chuyển ref cho Button để Menu/Popover đặt khung xổ dưới nút. */
export const Pill = forwardRef(function Pill({ label, value, ...props }, ref) {
  return (
    <Button
      ref={ref}
      variant={value ? "light" : "default"}
      radius="xl"
      size="xs"
      fw={value ? 600 : 500}
      rightSection={<IconChevronDown size={14} />}
      {...props}
    >
      {value ?? label}
    </Button>
  );
});

/** Nút xổ danh sách: chọn là lọc ngay; chọn lại mục đang chọn thì bỏ lọc. */
function MenuFilter({ label, options, value, onChange }) {
  const selected = options.find((option) => option.value === value);
  return (
    <Menu position="bottom-start" shadow="md">
      <Menu.Target>
        <Pill label={label} value={selected?.label} aria-label={selected ? `${label}: ${selected.label}` : label} />
      </Menu.Target>
      <Menu.Dropdown>
        {options.map((option) => (
          <Menu.Item
            key={option.value}
            onClick={() => onChange(option.value === value ? "" : option.value)}
            rightSection={option.value === value ? <IconCheck size={14} /> : null}
          >
            {option.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/** "Lương từ": ô số + tiền tệ, áp dụng khi Enter hoặc bấm "Áp dụng" (không gọi API theo từng phím). */
function SalaryFilter({ salaryMin, currency, currencies, onChange }) {
  const [opened, setOpened] = useState(false);
  const [amount, setAmount] = useState(salaryMin);
  const [unit, setUnit] = useState(currency || DEFAULT_CURRENCY);
  useEffect(() => setAmount(salaryMin), [salaryMin]);
  useEffect(() => setUnit(currency || DEFAULT_CURRENCY), [currency]);

  function apply() {
    const value = amount === "" || amount == null ? "" : String(amount);
    onChange({ salary_min: value, currency: value && unit !== DEFAULT_CURRENCY ? unit : "" });
    setOpened(false);
  }

  const current = salaryMin ? formatSalary({ salary_min: salaryMin, currency: currency || DEFAULT_CURRENCY }, { short: true }) : null;
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" trapFocus>
      <Popover.Target>
        <Pill
          label="Lương từ"
          value={current}
          aria-label={current ? `Lương từ: ${current}` : "Lương từ"}
          onClick={() => setOpened((o) => !o)}
        />
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" w={240}>
          <Group gap="xs" wrap="nowrap" align="flex-end">
            <NumberInput
              aria-label="Lương tối thiểu"
              placeholder="VD 15.000.000"
              min={0}
              step={1000000}
              thousandSeparator="."
              decimalSeparator=","
              allowNegative={false}
              hideControls
              value={amount}
              onChange={setAmount}
              onKeyDown={(event) => {
                if (event.key === "Enter") apply();
              }}
              style={{ flex: 1 }}
            />
            <Select
              aria-label="Tiền tệ"
              data={currencies.length ? currencies : [{ value: DEFAULT_CURRENCY, label: DEFAULT_CURRENCY }]}
              value={unit}
              onChange={(value) => setUnit(value ?? DEFAULT_CURRENCY)}
              allowDeselect={false}
              w={84}
              comboboxProps={{ withinPortal: false }}
            />
          </Group>
          <Button size="xs" onClick={apply}>
            Áp dụng
          </Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

const ORDERINGS = [
  { value: "newest", label: "Mới nhất" },
  { value: "relevance", label: "Liên quan nhất" },
  { value: "salary_desc", label: "Lương cao nhất" },
];

/**
 * Hàng nút lọc phụ dưới khối tìm kiếm (hình thức, loại hình, lương). Chọn là lọc ngay.
 * `filters` là các tham số lọc đang có trên URL; `onChange(changes)` ghi lên URL.
 */

export function JobFilters({ filters, options, onChange, onClear, hasFilters, ordering }) {
  // Không có từ khóa thì "Liên quan nhất" vô nghĩa: mặc định là mới nhất (khớp GET /api/jobs).
  const defaultOrdering = filters.q ? "relevance" : "newest";
  const orderingOptions = filters.q ? ORDERINGS : ORDERINGS.filter((o) => o.value !== "relevance");
  return (
    <Group justify="space-between" gap="sm" mb="sm">
      <Group gap="xs">
        <MenuFilter
          label="Hình thức"
          options={options.workModels.length ? options.workModels : FALLBACK_WORK_MODELS}
          value={filters.work_model}
          onChange={(value) => onChange({ work_model: value })}
        />
        <MenuFilter
          label="Loại hình"
          options={EMPLOYMENT_TYPES}
          value={filters.employment_type}
          onChange={(value) => onChange({ employment_type: value })}
        />
        <SalaryFilter
          salaryMin={filters.salary_min}
          currency={filters.currency}
          currencies={options.currencies}
          onChange={onChange}
        />
        {hasFilters && (
          <Button variant="subtle" size="xs" onClick={onClear}>
            Xóa lọc
          </Button>
        )}
      </Group>
      <Select
        aria-label="Sắp xếp"
        size="xs"
        w={160}
        allowDeselect={false}
        data={orderingOptions}
        value={orderingOptions.some((o) => o.value === ordering) ? ordering : defaultOrdering}
        onChange={(value) => onChange({ ordering: value === defaultOrdering ? "" : value })}
      />
    </Group>
  );
}
