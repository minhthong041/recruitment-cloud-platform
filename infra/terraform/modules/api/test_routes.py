"""Kiểm tra route của API Gateway (routes.json): khớp OpenAPI, không để lọt API cần đăng nhập.

Chạy từ gốc repo: python -m unittest discover -s infra/terraform/modules/api -p "test_*.py"
"""

import json
import re
import unittest
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
ROUTES_FILE = HERE / "routes.json"

# Service có route trên API Gateway: 4 service ECS (module.compute.api_paths) và Lambda thông báo.
SERVICES = {
    "user": "users",
    "job": "jobs",
    "application": "applications",
    "recommendation": "recommendations",
    "notification": "notifications",
}
METHODS = {"get", "post", "put", "patch", "delete"}


def load_routes():
    return json.loads(ROUTES_FILE.read_text(encoding="utf-8"))


def openapi_operations():
    """Trả về list (METHOD, path, is_public) của các service."""
    ops = []
    for service in SERVICES:
        spec_file = REPO / "docs" / "openapi" / f"{service}-service.yaml"
        spec = yaml.safe_load(spec_file.read_text(encoding="utf-8"))
        default_security = spec.get("security")
        for path, item in spec["paths"].items():
            for method, op in item.items():
                if method not in METHODS:
                    continue
                security = op.get("security", default_security)
                ops.append((method.upper(), path, security == []))
    return ops


def default_routes():
    """Route mặc định có Authorizer: ANY /api/<p> và ANY /api/<p>/{proxy+}."""
    keys = set()
    for prefix in SERVICES.values():
        keys.add(f"ANY /api/{prefix}")
        keys.add(f"ANY /api/{prefix}/{{proxy+}}")
    return keys


def sample_path(path):
    """Thay biến đường dẫn bằng giá trị mẫu để mô phỏng request thật."""
    return re.sub(r"\{(\w+)\}", lambda m: "1" if m.group(1) == "id" else "x", path)


def _match(pattern, path):
    """Trả về tuple hạng từng đoạn (nhỏ hơn = cụ thể hơn) nếu khớp, ngược lại None."""
    p_segs = pattern.strip("/").split("/")
    segs = path.strip("/").split("/")
    ranks = []
    for i, p in enumerate(p_segs):
        if p.endswith("+}"):
            # {proxy+} phải là đoạn cuối và khớp ít nhất một đoạn.
            if i != len(p_segs) - 1 or len(segs) <= i:
                return None
            ranks.append(2)
            return tuple(ranks)
        if i >= len(segs):
            return None
        if p.startswith("{"):
            ranks.append(1)
        elif p == segs[i]:
            ranks.append(0)
        else:
            return None
    if len(segs) != len(p_segs):
        return None
    return tuple(ranks)


def select_route(method, path, route_keys, method_first=False):
    """Mô phỏng cách HTTP API chọn route (tài liệu AWS "Working with routes for HTTP APIs"):
    1. khớp hoàn toàn chữ cố định, 2. khớp có {biến}, 3. khớp có {proxy+}.
    Trong cùng mức: so từng đoạn (chữ cố định > biến); hòa thì method cụ thể > ANY."""
    best_key, best_score = None, None
    for key in route_keys:
        route_method, pattern = key.split(" ", 1)
        if route_method not in (method, "ANY"):
            continue
        ranks = _match(pattern, path)
        if ranks is None:
            continue
        tier = 2 if 2 in ranks else (1 if 1 in ranks else 0)
        method_rank = 0 if route_method == method else 1
        # method_first: giả định ngược lại (method cụ thể thắng trước, rồi mới tới đường dẫn).
        # Tài liệu AWS không nói rõ thứ tự này, nên route "protected" phải an toàn theo cả hai cách.
        score = (method_rank, tier, ranks) if method_first else (tier, ranks, method_rank)
        if best_score is None or score < best_score:
            best_key, best_score = key, score
    return best_key


class RoutesTest(unittest.TestCase):
    def setUp(self):
        routes = load_routes()
        self.public = set(routes["public"])
        self.protected = set(routes["protected"])
        self.all_routes = default_routes() | self.public | self.protected
        self.ops = openapi_operations()

    def test_public_routes_match_openapi(self):
        expected = {f"{m} {p}" for m, p, is_public in self.ops if is_public}
        self.assertEqual(self.public, expected)

    def test_every_protected_operation_hits_authorized_route(self):
        for method, path, is_public in self.ops:
            if is_public:
                continue
            route = select_route(method, sample_path(path), self.all_routes)
            with self.subTest(op=f"{method} {path}", route=route):
                self.assertIsNotNone(route)
                self.assertNotIn(route, self.public)

    def test_protected_operations_safe_if_method_wins_first(self):
        for method, path, is_public in self.ops:
            if is_public:
                continue
            route = select_route(method, sample_path(path), self.all_routes, method_first=True)
            with self.subTest(op=f"{method} {path}", route=route):
                self.assertNotIn(route, self.public)

    def test_every_public_operation_hits_public_route(self):
        for method, path, is_public in self.ops:
            if not is_public:
                continue
            route = select_route(method, sample_path(path), self.all_routes)
            with self.subTest(op=f"{method} {path}", route=route):
                self.assertIn(route, self.public)

    def test_select_route_prefers_literal_over_variable(self):
        routes = {"GET /api/jobs/{id}", "ANY /api/jobs/mine", "ANY /api/jobs/{proxy+}"}
        self.assertEqual(select_route("GET", "/api/jobs/mine", routes), "ANY /api/jobs/mine")
        # Thiếu route cố định thì /api/jobs/mine rơi vào route công khai {id}:
        # lý do cần phần "protected".
        routes.discard("ANY /api/jobs/mine")
        self.assertEqual(select_route("GET", "/api/jobs/mine", routes), "GET /api/jobs/{id}")

    def test_protected_routes_are_not_public(self):
        self.assertEqual(self.public & self.protected, set())


if __name__ == "__main__":
    unittest.main()
