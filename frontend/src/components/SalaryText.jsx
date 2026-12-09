import { Text } from "@mantine/core";
import { formatSalary } from "../utils/salary.js";

/** Mức lương màu cam (màu riêng cho lương trong theme Peacock). */
export function SalaryText({ job, short = false, ...props }) {
  return (
    <Text c="orange.9" fw={700} {...props}>
      {formatSalary(job, { short })}
    </Text>
  );
}
