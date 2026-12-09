import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

/**
 * NC-C8: bật bộ quy tắc trợ năng khuyến nghị của eslint-plugin-jsx-a11y (plugin đã được eslint-config-next đăng ký,
 * ở đây chỉ thêm quy tắc). Các quy tắc còn nhiều vi phạm trong file nghiệp vụ tạm để mức `warn` — sẽ sửa dần
 * ở đợt nâng cấp giao diện theo miền rồi nâng lại thành `error`.
 */
const a11yRecommended = jsxA11y.flatConfigs.recommended.rules;

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{jsx,tsx}"],
    rules: {
      ...a11yRecommended,
      // `role` trên component tự viết (CourseShell role="TEACHER") là prop nghiệp vụ, không phải ARIA
      "jsx-a11y/aria-role": ["error", { ignoreNonDOM: true }],
      // Tạm `warn` (còn vi phạm trong file nghiệp vụ — xử lý ở đợt giao diện theo miền)
      "jsx-a11y/click-events-have-key-events": "warn",
      "jsx-a11y/no-static-element-interactions": "warn",
      "jsx-a11y/no-noninteractive-element-interactions": "warn",
      "jsx-a11y/interactive-supports-focus": "warn",
      "jsx-a11y/no-noninteractive-tabindex": "warn",
      "jsx-a11y/label-has-associated-control": "warn",
      "jsx-a11y/media-has-caption": "warn",
      // Tự đặt tiêu điểm vào ô đầu của hộp thoại vừa mở là chủ ý (đúng mẫu WAI-ARIA dialog); ngoài hộp thoại thì cân nhắc
      "jsx-a11y/no-autofocus": ["warn", { ignoreNonDOM: true }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "coverage/**",
  ]),
]);

export default eslintConfig;
