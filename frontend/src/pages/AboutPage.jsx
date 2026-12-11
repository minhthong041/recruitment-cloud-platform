import { Anchor, Avatar, Box, Button, Group, Text, Title } from "@mantine/core";
import { IconEye, IconRocket, IconTarget } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import classes from "./AboutPage.module.css";

// Nội dung tóm gọn theo docs/project_overview.md.
const STATEMENTS = [
  "Tìm đúng việc, tuyển đúng người.",
  "Kiến trúc vi dịch vụ, mỗi phần độc lập.",
  "Vận hành hoàn toàn trên đám mây AWS.",
];

// Số đếm từ repo (12/2026): dòng mã Python/JS/Terraform (làm tròn xuống), test pytest + Django + vitest, khối resource Terraform.
const STATS = [
  { value: 20000, plus: true, label: "Dòng mã nguồn" },
  { value: 728, label: "Bài kiểm thử tự động" },
  { value: 113, label: "Tài nguyên AWS trong Terraform" },
];

const PILLARS = [
  {
    icon: IconEye,
    title: "Tầm nhìn",
    text: "Trở thành nơi tìm việc gọn gàng cho mọi ngành nghề, từ kế toán, bán hàng tới lập trình. Hệ thống được thiết kế để chạy ổn định khi lượng người dùng tăng, mỗi dịch vụ mở rộng riêng mà không kéo theo phần còn lại.",
  },
  {
    icon: IconTarget,
    title: "Sứ mệnh",
    text: "Giúp ứng viên tìm đúng việc và nộp hồ sơ chỉ trong vài phút, nhận thông báo ngay khi có kết quả. Giúp nhà tuyển dụng đăng tin nhanh, nhận đúng hồ sơ cần đọc và duyệt ngay trên một màn hình.",
  },
  {
    icon: IconRocket,
    title: "Cách làm",
    text: "Thiết kế API trước rồi mới viết mã. Mỗi dịch vụ giữ cơ sở dữ liệu riêng, trao đổi qua API hoặc hàng đợi sự kiện. Hạ tầng khai báo bằng Terraform, mọi thay đổi đều qua kiểm thử tự động trước khi lên AWS.",
  },
];

const TEAM = [
  { initials: "TT", name: "Thanh Thủy", lines: ["Tài khoản, tin tuyển dụng", "Màn hình nhà tuyển dụng"] },
  { initials: "NL", name: "Nhật Lưu", lines: ["Nộp hồ sơ, gợi ý, thông báo", "Màn hình ứng viên"] },
  { initials: "MT", name: "Minh Thông", lines: ["Nhóm trưởng, hạ tầng AWS", "CI/CD, giao diện, đăng nhập"] },
];

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const canAnimate = () => typeof IntersectionObserver !== "undefined" && !prefersReducedMotion();

/** Trả về true khi phần tử lần đầu lọt vào màn hình. Không quan sát được (jsdom) hoặc người dùng giảm chuyển động thì true ngay. */
function useInView(ref) {
  const [inView, setInView] = useState(() => !canAnimate());
  useEffect(() => {
    const node = ref.current;
    if (inView || !node) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, inView]);
  return inView;
}

/** Bọc nội dung để nó trượt lên và hiện dần khi cuộn tới. `delay` (ms) để các phần tử cùng hàng hiện lần lượt. */
function Reveal({ as: Tag = "div", delay = 0, className = "", children, ...rest }) {
  const ref = useRef(null);
  const shown = useInView(ref);
  return (
    <Tag
      ref={ref}
      className={`${classes.reveal} ${shown ? classes.shown : ""} ${className}`}
      style={{ "--reveal-delay": `${delay}ms` }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Số đếm từ 0 lên `target` khi `active`; không có chuyển động thì trả ngay số cuối. */
function useCountUpValue(target, active, duration) {
  const [value, setValue] = useState(() => (canAnimate() ? 0 : target));
  useEffect(() => {
    if (!active || !canAnimate()) return undefined;
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, active, duration]);
  return value;
}

const formatNumber = (n, plus) => `${n.toLocaleString("vi-VN")}${plus ? "+" : ""}`;

function Stats() {
  const ref = useRef(null);
  const inView = useInView(ref);
  return (
    <section aria-label="Con số" ref={ref}>
      <ul className={classes.stats}>
        {STATS.map((stat, i) => (
          <li
            key={stat.label}
            className={`${classes.reveal} ${inView ? classes.shown : ""} ${classes.stat}`}
            style={{ "--reveal-delay": `${i * 150}ms` }}
          >
            <StatValue target={stat.value} plus={stat.plus} active={inView} />
            <Text className={classes.statLabel}>{stat.label}</Text>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatValue({ target, plus, active }) {
  return <span className={classes.statValue}>{formatNumber(useCountUpValue(target, active, 1400), plus)}</span>;
}

/** Sơ đồ đường đi của request trong banner: vẽ ra một lần khi mở trang. */
function ArchitectureArt() {
  const below = { dx: 0, dy: 30, anchor: "middle" };
  const right = { dx: 16, dy: 5, anchor: "start" };
  const nodes = [
    { id: "user", x: 30, y: 170, label: "Trình duyệt", ...below },
    { id: "cf", x: 140, y: 170, label: "CloudFront", ...below },
    { id: "gw", x: 250, y: 170, label: "API Gateway", ...below },
    { id: "ecs", x: 370, y: 170, label: "ECS Fargate", dx: -12, dy: -16, anchor: "end" },
    { id: "rds", x: 500, y: 70, label: "RDS", ...right },
    { id: "ddb", x: 500, y: 170, label: "DynamoDB", ...right },
    { id: "sqs", x: 370, y: 280, label: "SQS", ...below },
    { id: "lambda", x: 470, y: 280, label: "Lambda", ...below },
    { id: "ses", x: 570, y: 280, label: "SES", accent: true, ...below },
  ];
  const at = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const links = [
    ["user", "cf"], ["cf", "gw"], ["gw", "ecs"], ["ecs", "rds"], ["ecs", "ddb"],
    ["ecs", "sqs"], ["sqs", "lambda"], ["lambda", "ddb"], ["lambda", "ses"],
  ];
  return (
    <svg viewBox="-40 30 680 290" className={classes.art} aria-hidden="true" focusable="false">
      {links.map(([from, to], i) => (
        <line
          key={`${from}-${to}`}
          x1={at[from].x}
          y1={at[from].y}
          x2={at[to].x}
          y2={at[to].y}
          className={classes.artLink}
          pathLength="1"
          style={{ animationDelay: `${300 + i * 110}ms` }}
        />
      ))}
      {nodes.map((n, i) => (
        <g key={n.id} className={classes.artNode} style={{ animationDelay: `${100 + i * 90}ms` }}>
          <circle cx={n.x} cy={n.y} r="9" className={n.accent ? classes.artDotAccent : classes.artDot} />
          <text x={n.x + n.dx} y={n.y + n.dy} textAnchor={n.anchor} className={classes.artLabel}>
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Trang "Về chúng tôi": banner, ba câu định vị, con số, tầm nhìn – sứ mệnh, đội ngũ. Mỗi phần hiện dần khi cuộn tới. */
export default function AboutPage() {
  return (
    <div className={classes.page}>
      <Box component="header" className={classes.banner}>
        <div className={classes.bannerText}>
          <Group gap={6} className={classes.breadcrumb} component="nav" aria-label="Vị trí trang">
            <Anchor component={Link} to="/" className={classes.breadcrumbLink}>
              Trang chủ
            </Anchor>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Về chúng tôi</span>
          </Group>
          <Title order={1} className={classes.bannerTitle}>
            Về Recruitment Cloud
          </Title>
          <Text className={classes.bannerLead}>Nền tảng tuyển dụng trên AWS, đồ án của ba sinh viên.</Text>
          <Group gap="sm" mt="xl">
            <Button component={Link} to="/jobs" variant="white" size="md">
              Xem việc làm
            </Button>
            <Button component="a" href="#team" variant="outline" size="md" className={classes.bannerGhost}>
              Gặp đội ngũ
            </Button>
          </Group>
        </div>
        <ArchitectureArt />
      </Box>

      <section aria-label="Định vị" className={classes.statements}>
        {STATEMENTS.map((line) => (
          <Reveal as="p" key={line} className={classes.statement}>
            {line}
          </Reveal>
        ))}
      </section>

      <Stats />

      <section aria-label="Tầm nhìn và sứ mệnh" className={classes.pillars}>
        {PILLARS.map(({ icon: Icon, title, text }) => (
          <Reveal key={title} className={classes.pillar}>
            <div className={classes.pillarHead}>
              <span className={classes.pillarIcon}>
                <Icon size={30} stroke={1.5} />
              </span>
              <Title order={2} size="h3" mt="sm">
                {title}
              </Title>
            </div>
            <div>
              <Text className={classes.pillarText}>{text}</Text>
            </div>
          </Reveal>
        ))}
      </section>

      <section aria-labelledby="team-title" id="team">
        <Reveal>
          <Title order={2} id="team-title" className={classes.sectionTitle}>
            Đội ngũ
          </Title>
        </Reveal>
        <div className={classes.team}>
          {TEAM.map((member, i) => (
            <Reveal key={member.name} delay={i * 140} className={classes.member}>
              <Avatar size={64} radius="xl" className={classes.memberAvatar} aria-hidden>
                {member.initials}
              </Avatar>
              <div>
                <Text fw={700} size="lg">
                  {member.name}
                </Text>
                {member.lines.map((line, i) => (
                  <Text key={line} size="sm" className={i === 0 ? classes.memberRole : classes.memberLine}>
                    {line}
                  </Text>
                ))}
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <Reveal as="section" aria-label="Bắt đầu" className={classes.cta}>
        <Title order={2} className={classes.ctaTitle}>
          Sẵn sàng bắt đầu?
        </Title>
        <Group gap="sm" justify="center" mt="lg">
          <Button component={Link} to="/register" variant="white" size="md">
            Tạo tài khoản
          </Button>
          <Button component={Link} to="/jobs" variant="outline" size="md" className={classes.bannerGhost}>
            Xem việc làm
          </Button>
        </Group>
      </Reveal>
    </div>
  );
}
