import { beforeAll } from "vitest";
import { preloadPages } from "../router.jsx";

// Trang được lazy-load (router.jsx): file test render router import file này để tải trước mọi trang,
// nhờ đó trang render ngay như trước khi lazy-load, không phải chờ chunk.
// Import tĩnh vẫn an toàn với vi.mock vì vitest đưa vi.mock lên trước mọi import của file test.
beforeAll(() => preloadPages());
