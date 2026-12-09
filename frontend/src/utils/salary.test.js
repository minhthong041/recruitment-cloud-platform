import { describe, expect, it } from "vitest";
import { formatSalary } from "./salary.js";

describe("formatSalary", () => {
  it("short form shortens VND to millions", () => {
    expect(formatSalary({ salary_min: 20000000, salary_max: 30000000, currency: "VND" }, { short: true })).toBe(
      "20 – 30 triệu",
    );
    expect(formatSalary({ salary_min: 15000000, currency: "VND" }, { short: true })).toBe("Từ 15 triệu");
    expect(formatSalary({ salary_max: 20000000, currency: "VND" }, { short: true })).toBe("Đến 20 triệu");
    expect(formatSalary({ salary_min: 15500000, salary_max: 20000000, currency: "VND" }, { short: true })).toBe(
      "15,5 – 20 triệu",
    );
  });

  it("short form keeps other currencies in full", () => {
    expect(formatSalary({ salary_min: 2000, salary_max: 3000, currency: "USD" }, { short: true })).toBe(
      "2.000 – 3.000 USD",
    );
  });

  it("no salary is negotiable", () => {
    expect(formatSalary({ currency: "VND" }, { short: true })).toBe("Thỏa thuận");
    expect(formatSalary({})).toBe("Thỏa thuận");
  });

  it("full form is unchanged", () => {
    expect(formatSalary({ salary_min: 20000000, salary_max: 30000000, currency: "VND" })).toBe(
      "20.000.000 – 30.000.000 VND",
    );
  });
});
