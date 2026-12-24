import { Anchor, Avatar, Box, Button, Group, Text, Title } from "@mantine/core";
import { IconEye, IconRocket, IconTarget } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import classes from "./AboutPage.module.css";

// Giới thiệu trang web cho người dùng: JobStream làm được gì cho ứng viên và nhà tuyển dụng.
const STATEMENTS = [
  "Tìm đúng việc, tuyển đúng người.",
  "Nộp hồ sơ trong vài phút.",
  "Biết kết quả ngay khi có.",
];

// Ba bước của ứng viên trên JobStream.
const STEPS = [
  { value: "01", label: "Tìm việc theo từ khóa, tỉnh thành, kỹ năng" },
  { value: "02", label: "Nộp hồ sơ kèm CV và thư giới thiệu" },
  { value: "03", label: "Nhận thông báo kết quả và lịch phỏng vấn" },
];

const PILLARS = [
  {
    icon: IconTarget,
    title: "Ứng viên",
    text: "Tìm việc ở mọi ngành nghề, từ kế toán, bán hàng tới lập trình. Lưu hồ sơ một lần rồi nộp cho nhiều tin, theo dõi trạng thái từng hồ sơ, xác nhận lịch phỏng vấn và nhận gợi ý việc làm hợp với mình.",
  },
  {
    icon: IconRocket,
    title: "Nhà tuyển dụng",
    text: "Tạo trang công ty, đăng tin tuyển dụng trong vài phút. Xem hồ sơ ứng viên, duyệt hoặc từ chối và đặt lịch phỏng vấn ngay trên một màn hình. Ứng viên được báo qua thông báo và email.",
  },
  {
    icon: IconEye,
    title: "Cam kết",
    text: "Giao diện gọn, dùng tốt trên cả điện thoại. Thông tin tin tuyển dụng rõ ràng: mức lương, địa điểm, kỹ năng cần có. Hồ sơ và CV của bạn được bảo vệ, chỉ bạn và nhà tuyển dụng bạn nộp hồ sơ mới xem được.",
  },
];

const TEAM = [
  { initials: "TT", name: "Thanh Thủy", lines: ["Tài khoản, tin tuyển dụng", "Màn hình nhà tuyển dụng"] },
  { initials: "NL", name: "Nhật Lưu", lines: ["Nộp hồ sơ, gợi ý, thông báo", "Màn hình ứng viên"] },
  { initials: "MT", name: "Minh Thông", lines: ["Nhóm trưởng, hạ tầng AWS", "CI/CD, giao diện, đăng nhập"] },
  { initials: "HQ", name: "Hoàng Quân", lines: ["Khu vực quản trị", "Khóa tài khoản, kiểm duyệt tin, thống kê"] },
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

function Steps() {
  const ref = useRef(null);
  const inView = useInView(ref);
  return (
    <section aria-label="Cách hoạt động" ref={ref}>
      <ol className={classes.stats}>
        {STEPS.map((step, i) => (
          <li
            key={step.value}
            className={`${classes.reveal} ${inView ? classes.shown : ""} ${classes.stat}`}
            style={{ "--reveal-delay": `${i * 150}ms` }}
          >
            <span className={classes.statValue}>{step.value}</span>
            <Text className={classes.statLabel}>{step.label}</Text>
          </li>
        ))}
      </ol>
    </section>
  );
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

/** Trang "Về chúng tôi": banner, ba câu định vị, ba bước dùng, dành cho ứng viên – nhà tuyển dụng, đội ngũ. Mỗi phần hiện dần khi cuộn tới. */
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
            Về JobStream
          </Title>
          <Text className={classes.bannerLead}>Nơi ứng viên tìm việc, nhà tuyển dụng tìm người.</Text>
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

      <Steps />

      <section aria-label="Dành cho ai" className={classes.pillars}>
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
