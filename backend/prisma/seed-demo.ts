/**
 * DỮ LIỆU DEMO — một lớp học đầy đủ 20 học viên để trình diễn và kiểm thử toàn bộ tính năng.
 *
 *   npm run seed:demo            tạo (hoặc tạo lại) lớp demo
 *   npm run seed:demo -- --remove  gỡ lớp demo
 *
 * - Độc lập với `npm run seed`: chỉ đụng tới khóa học mã DEMOAI26 và bộ câu hỏi "Demo · DEMOAI26";
 *   các môn mẫu khác giữ nguyên. Chạy lại bao nhiêu lần cũng được (xóa lớp demo cũ rồi tạo mới).
 * - Dùng chung tài khoản giáo viên / quản trị của bộ seed chính (tự tạo nếu chưa có), thêm 20 học viên demo01…demo20.
 * - Số liệu sinh bằng bộ số ngẫu nhiên có hạt giống cố định nên mọi máy trong nhóm ra cùng một bộ dữ liệu.
 *
 * Phủ các tính năng: nội dung theo chủ đề (trang / liên kết / nhãn / tệp), mục tiêu học tập (Bloom),
 * ngân hàng câu hỏi (giải thích đáp án, bài nguồn, mục tiêu, nhãn kỹ năng), đề kiểm tra với lượt làm của cả lớp
 * (đủ dữ liệu cho "Phân tích đề"), làm lại nhiều lượt, bài tập + bài nộp + chấm điểm + nộp trễ, sổ điểm, tiến độ học,
 * thông báo lớp, thông báo cá nhân, lịch, và câu hỏi do AI soạn đang chờ duyệt.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient, Prisma } from '../src/generated/prisma/client.js';
import {
  ActivityStatus,
  ActorType,
  AiDraftStatus,
  AnnouncementStatus,
  AnswerReviewMode,
  AttemptGradingMethod,
  AttemptStatus,
  BloomLevel,
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  GradeCategory,
  GradingMethod,
  LessonStatus,
  LessonType,
  QuestionType,
  ResourceParent,
  UserRole,
  UserStatus,
} from '../src/generated/prisma/enums.js';
import { DEFAULT_MODULE_TITLE } from '../src/modules/learning-content/learning-content.constants.js';
import { sanitizeRichHtml } from '../src/modules/learning-content/utils/html-sanitizer.js';
import { buildLessonFields } from '../src/modules/learning-content/utils/lesson-fields.js';
import { seedNotifications } from './seed-notifications.js';
import { APP_TIME_ZONE } from '../src/common/constants/time-zone.js';
import { PG_SESSION_OPTIONS as SESSION_OPTIONS } from '../src/common/constants/time-zone.js';

const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:123456@localhost:5432/classroom_hub?schema=public';
// Dữ liệu mẫu đặt giờ theo lịch học Việt Nam (setHours…): cố định múi giờ để chạy trên máy chủ ở nước nào cũng đúng
process.env.TZ = APP_TIME_ZONE;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: SESSION_OPTIONS }) });

const PASSWORD = 'Password123@';
const CODE = 'DEMOAI26';
const SET_NAME = `Demo · ${CODE}`;
const TEACHER_EMAIL = 'teacher@classroomhub.edu.vn';
const ADMIN_EMAIL = 'admin@classroomhub.edu.vn';

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);
const dec = (value: number) => new Prisma.Decimal(value.toFixed(2));

/** Bộ sinh số ngẫu nhiên có hạt giống cố định (mulberry32) — cùng dữ liệu trên mọi máy */
function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = createRandom(20261119);

// ==============================================================================
// HỌC VIÊN — 20 người, năng lực trải đều từ yếu tới giỏi (không xếp theo thứ tự tên)
// ==============================================================================
const STUDENT_NAMES = [
  'Nguyễn Minh Anh', 'Trần Quốc Bảo', 'Lê Thị Cẩm', 'Phạm Đức Duy', 'Hoàng Gia Hân',
  'Vũ Hải Đăng', 'Đặng Khánh Linh', 'Bùi Nhật Minh', 'Đỗ Phương Nam', 'Ngô Thanh Ngân',
  'Dương Tuấn Phong', 'Lý Bảo Quyên', 'Phan Anh Quân', 'Trịnh Thu Trang', 'Mai Đức Thịnh',
  'Hồ Ngọc Uyên', 'Võ Hoàng Việt', 'Đinh Yến Vy', 'Tạ Hữu Khang', 'Lâm Mỹ Tâm',
];
interface DemoStudent {
  id: bigint;
  name: string;
  /** Năng lực (−1,7 … 1,7): quyết định xác suất làm đúng, điểm bài tập, mức chăm học */
  ability: number;
}

// ==============================================================================
// NỘI DUNG KHÓA HỌC
// ==============================================================================
interface DemoLesson {
  title: string;
  type?: LessonType;
  content?: string;
  description?: string;
  externalUrl?: string;
  status?: LessonStatus;
  file?: { fileName: string; sizeKb: number; mimeType: string };
}
interface DemoModule {
  key: string;
  title: string;
  /** Tuần học chủ đề này trong kịch bản demo (chỉ dùng để mô phỏng tiến độ; bỏ trống với chủ đề "Chung") */
  week?: number;
  lessons: DemoLesson[];
  objectives?: [BloomLevel, string][];
}

const MODULES: DemoModule[] = [
  {
    key: 'general',
    title: DEFAULT_MODULE_TITLE,
    lessons: [
      {
        title: 'Chào mừng đến với lớp Lập trình Web cơ bản',
        type: LessonType.LABEL,
        content:
          '<h3>👋 Chào mừng các bạn!</h3><p>Lịch học: <b>Thứ 3, tiết 1–4</b>, phòng <b>A3-201</b>. Mỗi tuần một chủ đề; ' +
          'cuối mỗi chương có bài tập và bài kiểm tra ngắn. Điểm quá trình chiếm <mark>40%</mark> tổng kết.</p>',
      },
      {
        title: 'Nhóm trao đổi của lớp',
        type: LessonType.URL,
        externalUrl: 'https://zalo.me/g/demo-lap-trinh-web',
        description: '<p>Tham gia nhóm để nhận thông báo nhanh và hỏi bài.</p>',
      },
      {
        title: 'Đề cương chi tiết môn học',
        type: LessonType.FILE,
        description: '<p>Tệp mẫu của dữ liệu demo — chỉ để xem cách hiển thị, không tải về được.</p>',
        file: { fileName: 'de-cuong-lap-trinh-web-co-ban.pdf', sizeKb: 380, mimeType: 'application/pdf' },
      },
    ],
  },
  {
    key: 'html',
    title: 'Chương 1: HTML và cấu trúc trang web',
    week: 1,
    objectives: [
      [BloomLevel.REMEMBER, 'Liệt kê các thành phần chính của một tài liệu HTML'],
      [BloomLevel.UNDERSTAND, 'Giải thích vai trò của thẻ ngữ nghĩa đối với khả năng truy cập và tìm kiếm'],
      [BloomLevel.APPLY, 'Vận dụng các thẻ ngữ nghĩa để dựng cấu trúc cho một trang nội dung'],
    ],
    lessons: [
      {
        title: 'Cấu trúc một tài liệu HTML',
        content:
          '<h3>Một tài liệu HTML gồm những gì?</h3>' +
          '<p>Mọi trang web bắt đầu bằng khai báo <code>&lt;!DOCTYPE html&gt;</code>. Khai báo này không phải là một thẻ; nó báo cho trình duyệt biết trang được viết theo chuẩn HTML5 để hiển thị ở chế độ chuẩn thay vì chế độ tương thích cũ.</p>' +
          '<p>Tiếp theo là phần tử gốc <code>&lt;html&gt;</code>, thường kèm thuộc tính <code>lang</code> (ví dụ <code>lang="vi"</code>). Thuộc tính này giúp trình đọc màn hình chọn đúng giọng đọc và giúp công cụ tìm kiếm hiểu ngôn ngữ của nội dung.</p>' +
          '<h3>Phần head và phần body</h3>' +
          '<p>Phần <code>&lt;head&gt;</code> chứa thông tin <b>không hiển thị trực tiếp</b> trên trang: tiêu đề trên thẻ trình duyệt (<code>&lt;title&gt;</code>), bảng mã ký tự (<code>&lt;meta charset="utf-8"&gt;</code>), mô tả trang và các liên kết tới tệp CSS. Thiếu khai báo bảng mã, tiếng Việt có dấu có thể bị hiển thị sai.</p>' +
          '<p>Phần <code>&lt;body&gt;</code> chứa mọi thứ người dùng nhìn thấy: tiêu đề, đoạn văn, hình ảnh, liên kết, biểu mẫu.</p>' +
          '<h3>Phần tử khối và phần tử nội dòng</h3>' +
          '<ul><li><b>Phần tử khối</b> như <code>&lt;p&gt;</code>, <code>&lt;div&gt;</code>, <code>&lt;section&gt;</code> luôn bắt đầu trên một dòng mới và chiếm hết chiều ngang có thể.</li>' +
          '<li><b>Phần tử nội dòng</b> như <code>&lt;span&gt;</code>, <code>&lt;a&gt;</code>, <code>&lt;strong&gt;</code> chỉ chiếm vừa đủ nội dung và nằm chung dòng với văn bản xung quanh.</li></ul>' +
          '<p>Liên kết được tạo bằng thẻ <code>&lt;a&gt;</code> với thuộc tính <code>href</code>. Danh sách có thứ tự dùng <code>&lt;ol&gt;</code>, danh sách không thứ tự dùng <code>&lt;ul&gt;</code>, mỗi mục là một <code>&lt;li&gt;</code>.</p>',
      },
      {
        title: 'HTML ngữ nghĩa và khả năng truy cập',
        content:
          '<h3>Vì sao cần thẻ ngữ nghĩa?</h3>' +
          '<p>Thẻ ngữ nghĩa là thẻ mà tên của nó nói lên ý nghĩa của nội dung bên trong. So với việc dùng toàn <code>&lt;div&gt;</code>, thẻ ngữ nghĩa giúp trình đọc màn hình, công cụ tìm kiếm và cả lập trình viên hiểu cấu trúc trang mà không cần đọc CSS.</p>' +
          '<h3>Các thẻ thường dùng</h3>' +
          '<ul><li><code>&lt;header&gt;</code>: phần đầu của trang hoặc của một khu vực nội dung.</li>' +
          '<li><code>&lt;nav&gt;</code>: nhóm liên kết điều hướng chính.</li>' +
          '<li><code>&lt;main&gt;</code>: nội dung chính của trang; mỗi trang chỉ nên có <b>một</b> phần tử main đang hiển thị.</li>' +
          '<li><code>&lt;article&gt;</code>: một nội dung độc lập, có thể đem phát hành lại ở nơi khác mà vẫn đủ nghĩa, ví dụ một bài viết hay một bình luận.</li>' +
          '<li><code>&lt;section&gt;</code>: một phần nội dung theo chủ đề, thường có tiêu đề riêng.</li>' +
          '<li><code>&lt;footer&gt;</code>: phần chân trang hoặc chân của một khu vực.</li></ul>' +
          '<p>Các thẻ <code>&lt;div&gt;</code> và <code>&lt;span&gt;</code> <b>không mang ý nghĩa</b>; chỉ dùng chúng khi không có thẻ ngữ nghĩa nào phù hợp và chỉ cần một cái hộp để định dạng.</p>' +
          '<h3>Khả năng truy cập</h3>' +
          '<p>Mỗi hình ảnh mang thông tin cần có thuộc tính <code>alt</code> mô tả nội dung ảnh. Trình đọc màn hình sẽ đọc phần mô tả này, và trình duyệt hiện nó khi ảnh không tải được. Ảnh chỉ để trang trí thì để <code>alt=""</code>.</p>' +
          '<p>Các tiêu đề từ <code>&lt;h1&gt;</code> đến <code>&lt;h6&gt;</code> nên theo đúng thứ bậc, không nhảy cấp chỉ vì muốn chữ to hay nhỏ — kích thước chữ là việc của CSS.</p>',
      },
      {
        title: 'Tài liệu tham khảo HTML của MDN',
        type: LessonType.URL,
        externalUrl: 'https://developer.mozilla.org/vi/docs/Web/HTML',
        description: '<p>Tra cứu đầy đủ các thẻ và thuộc tính.</p>',
      },
    ],
  },
  {
    key: 'css',
    title: 'Chương 2: CSS và bố cục',
    week: 2,
    objectives: [
      [BloomLevel.UNDERSTAND, 'Giải thích cách trình duyệt chọn quy tắc CSS khi có nhiều quy tắc cùng áp dụng'],
      [BloomLevel.APPLY, 'Vận dụng Flexbox để dựng bố cục một chiều cho thanh điều hướng và danh sách thẻ'],
      [BloomLevel.ANALYZE, 'Phân tích mô hình hộp để tìm nguyên nhân phần tử bị tràn hoặc lệch kích thước'],
    ],
    lessons: [
      {
        title: 'Bộ chọn CSS và độ ưu tiên',
        content:
          '<h3>Bộ chọn</h3>' +
          '<p>Bộ chọn cho trình duyệt biết quy tắc áp dụng cho phần tử nào. Ba loại cơ bản: bộ chọn <b>thẻ</b> (<code>p</code>), bộ chọn <b>lớp</b> bắt đầu bằng dấu chấm (<code>.the</code>) và bộ chọn <b>id</b> bắt đầu bằng dấu thăng (<code>#menu</code>). Một lớp dùng lại được cho nhiều phần tử, còn một id chỉ nên xuất hiện một lần trong trang.</p>' +
          '<h3>Độ ưu tiên</h3>' +
          '<p>Khi nhiều quy tắc cùng đặt một thuộc tính cho một phần tử, trình duyệt so độ ưu tiên: bộ chọn id thắng bộ chọn lớp, bộ chọn lớp thắng bộ chọn thẻ. Nếu độ ưu tiên bằng nhau, quy tắc viết <b>sau</b> sẽ thắng. Kiểu viết thẳng trong thuộc tính <code>style</code> của phần tử thắng mọi bộ chọn trong tệp CSS.</p>' +
          '<h3>Mô hình hộp</h3>' +
          '<p>Mỗi phần tử là một cái hộp gồm bốn lớp tính từ trong ra ngoài: <b>nội dung</b>, <b>padding</b> (khoảng đệm bên trong), <b>border</b> (viền) và <b>margin</b> (khoảng cách với phần tử khác).</p>' +
          '<p>Mặc định, <code>width</code> chỉ tính phần nội dung, nên thêm padding hay border sẽ làm hộp to ra. Với <code>box-sizing: border-box</code>, <code>width</code> đã bao gồm cả padding và border — hộp giữ đúng kích thước đã đặt, dễ tính bố cục hơn.</p>' +
          '<h3>Đơn vị</h3>' +
          '<p><code>px</code> là đơn vị tuyệt đối. <code>em</code>, <code>rem</code> và <code>%</code> là đơn vị tương đối: <code>rem</code> tính theo cỡ chữ của phần tử gốc, <code>em</code> theo cỡ chữ của chính phần tử, còn <code>%</code> theo phần tử cha.</p>',
      },
      {
        title: 'Bố cục với Flexbox',
        content:
          '<h3>Bật Flexbox</h3>' +
          '<p>Flexbox là cách dàn các phần tử theo <b>một chiều</b>: hàng ngang hoặc cột dọc. Để dùng, đặt <code>display: flex</code> cho <b>phần tử cha</b>; các phần tử con trực tiếp tự trở thành mục flex.</p>' +
          '<h3>Hai trục</h3>' +
          '<p>Flexbox có trục chính và trục phụ. Mặc định trục chính chạy theo hàng ngang. Thuộc tính <code>justify-content</code> căn các mục theo <b>trục chính</b> (ví dụ <code>center</code>, <code>space-between</code>), còn <code>align-items</code> căn theo <b>trục phụ</b>. Đổi <code>flex-direction</code> thành <code>column</code> thì hai trục đổi vai cho nhau.</p>' +
          '<h3>Khoảng cách và xuống dòng</h3>' +
          '<p>Thuộc tính <code>gap</code> đặt khoảng cách giữa các mục mà không cần margin. <code>flex-wrap: wrap</code> cho phép các mục xuống dòng khi không đủ chỗ.</p>' +
          '<h3>Co giãn</h3>' +
          '<p><code>flex-grow</code> quyết định mục nào được chia phần chỗ trống còn dư; <code>flex-shrink</code> quyết định mục nào co lại khi thiếu chỗ. Cách viết gọn <code>flex: 1</code> cho mọi mục khiến chúng chia đều chiều rộng.</p>' +
          '<p>Thuộc tính <code>order</code> đổi thứ tự hiển thị của một mục mà không cần sửa HTML, nhưng thứ tự đọc của trình đọc màn hình vẫn theo HTML.</p>',
      },
    ],
  },
  {
    key: 'js',
    title: 'Chương 3: JavaScript cơ bản',
    week: 3,
    objectives: [
      [BloomLevel.REMEMBER, 'Nhận biết các kiểu dữ liệu nguyên thủy trong JavaScript'],
      [BloomLevel.UNDERSTAND, 'Phân biệt khai báo biến bằng let và const'],
      [BloomLevel.APPLY, 'Vận dụng các phương thức của mảng để xử lý một danh sách dữ liệu'],
    ],
    lessons: [
      {
        title: 'Biến, kiểu dữ liệu và toán tử',
        content:
          '<h3>Khai báo biến</h3>' +
          '<p>Dùng <code>let</code> cho biến sẽ được gán lại và <code>const</code> cho biến không gán lại. Với <code>const</code>, tên biến luôn trỏ tới cùng một giá trị; nếu giá trị là mảng hay đối tượng thì vẫn sửa được nội dung bên trong. Cả hai đều có phạm vi khối: biến chỉ tồn tại trong cặp ngoặc nhọn nơi nó được khai báo.</p>' +
          '<h3>Kiểu dữ liệu</h3>' +
          '<p>Các kiểu nguyên thủy gồm chuỗi, số, boolean, <code>undefined</code>, <code>null</code>, <code>bigint</code> và <code>symbol</code>. Toán tử <code>typeof</code> trả về tên kiểu dưới dạng chuỗi. Có một ngoại lệ nổi tiếng: <code>typeof null</code> trả về <code>"object"</code> — một lỗi lịch sử của ngôn ngữ được giữ lại để không làm hỏng các trang cũ.</p>' +
          '<h3>So sánh</h3>' +
          '<p>Toán tử <code>===</code> so sánh cả giá trị lẫn kiểu, còn <code>==</code> tự chuyển kiểu trước khi so nên dễ cho kết quả bất ngờ (<code>"5" == 5</code> là đúng). Nên dùng <code>===</code> trong hầu hết trường hợp.</p>' +
          '<h3>Giá trị falsy</h3>' +
          '<p>Trong điều kiện, các giá trị <code>false</code>, <code>0</code>, chuỗi rỗng <code>""</code>, <code>null</code>, <code>undefined</code> và <code>NaN</code> được coi là sai. Mọi giá trị khác đều được coi là đúng — kể cả chuỗi <code>"0"</code> và mảng rỗng.</p>' +
          '<p>Chuỗi mẫu viết trong dấu nháy ngược cho phép chèn biểu thức bằng <code>${...}</code> và xuống dòng tự nhiên.</p>',
      },
      {
        title: 'Hàm và mảng',
        content:
          '<h3>Hàm</h3>' +
          '<p>Hàm gói một đoạn việc để gọi lại nhiều lần. Hàm mũi tên là cách viết ngắn: <code>const cong = (a, b) =&gt; a + b</code>. Khi thân hàm chỉ có một biểu thức, kết quả của biểu thức được trả về mà không cần viết <code>return</code>.</p>' +
          '<h3>Mảng</h3>' +
          '<p>Mảng lưu một danh sách có thứ tự, chỉ số bắt đầu từ 0. Thuộc tính <code>length</code> cho biết số phần tử. Phương thức <code>push</code> thêm phần tử vào <b>cuối</b> mảng và làm thay đổi chính mảng đó.</p>' +
          '<h3>Xử lý danh sách</h3>' +
          '<ul><li><code>map</code> tạo một <b>mảng mới</b> cùng độ dài, mỗi phần tử là kết quả biến đổi phần tử tương ứng; mảng gốc không đổi.</li>' +
          '<li><code>filter</code> tạo mảng mới chỉ gồm các phần tử thỏa điều kiện.</li>' +
          '<li><code>find</code> trả về phần tử đầu tiên thỏa điều kiện, hoặc <code>undefined</code> nếu không có.</li>' +
          '<li><code>reduce</code> gộp cả mảng thành một giá trị, ví dụ tính tổng.</li></ul>' +
          '<p>Ba phương thức đầu không sửa mảng gốc, nên có thể nối chuỗi với nhau: lọc trước rồi biến đổi sau.</p>',
      },
    ],
  },
  {
    key: 'dom',
    title: 'Chương 4: DOM và sự kiện',
    week: 5,
    objectives: [
      [BloomLevel.UNDERSTAND, 'Giải thích mối quan hệ giữa tài liệu HTML và cây DOM'],
      [BloomLevel.APPLY, 'Vận dụng querySelector và classList để thay đổi giao diện theo thao tác của người dùng'],
      [BloomLevel.ANALYZE, 'Phân tích thứ tự lan truyền của sự kiện qua các phần tử lồng nhau'],
    ],
    lessons: [
      {
        title: 'DOM là gì và cách truy vấn phần tử',
        content:
          '<h3>Cây DOM</h3>' +
          '<p>Khi tải trang, trình duyệt đọc HTML và dựng nên một cây đối tượng gọi là DOM. Mỗi thẻ trở thành một nút trên cây; thẻ lồng bên trong là nút con. JavaScript không sửa tệp HTML mà sửa cây DOM, và trình duyệt vẽ lại trang theo cây đó.</p>' +
          '<h3>Tìm phần tử</h3>' +
          '<p><code>document.querySelector(boChon)</code> trả về <b>phần tử đầu tiên</b> khớp với bộ chọn CSS, hoặc <code>null</code> nếu không có. <code>document.querySelectorAll(boChon)</code> trả về danh sách mọi phần tử khớp. Vì dùng cú pháp bộ chọn CSS nên tìm theo lớp phải có dấu chấm, theo id phải có dấu thăng.</p>' +
          '<h3>Đổi nội dung</h3>' +
          '<p><code>textContent</code> đặt nội dung dạng văn bản thuần: mọi ký tự đều được hiển thị nguyên văn. <code>innerHTML</code> thì phân tích chuỗi thành HTML; chèn dữ liệu do người dùng nhập bằng <code>innerHTML</code> có thể làm trang chạy mã độc. Vì vậy mặc định nên dùng <code>textContent</code>.</p>' +
          '<h3>Đổi kiểu dáng</h3>' +
          '<p>Thay vì sửa từng thuộc tính <code>style</code>, nên thêm bớt lớp bằng <code>classList</code>: <code>add</code>, <code>remove</code> và <code>toggle</code> (có thì bỏ, chưa có thì thêm). Kiểu dáng vẫn nằm trong CSS, còn JavaScript chỉ bật tắt trạng thái.</p>',
      },
      {
        title: 'Xử lý sự kiện',
        content:
          '<h3>Lắng nghe sự kiện</h3>' +
          '<p>Người dùng bấm chuột, gõ phím hay gửi biểu mẫu đều sinh ra sự kiện. Dùng <code>phanTu.addEventListener("click", ham)</code> để đăng ký một hàm chạy khi sự kiện xảy ra. Một phần tử có thể có nhiều hàm lắng nghe cho cùng một sự kiện.</p>' +
          '<h3>Đối tượng sự kiện</h3>' +
          '<p>Hàm xử lý nhận một đối tượng sự kiện. <code>event.target</code> là phần tử nơi sự kiện phát sinh. <code>event.preventDefault()</code> chặn hành vi mặc định của trình duyệt, ví dụ không cho biểu mẫu tải lại trang khi bấm gửi.</p>' +
          '<h3>Lan truyền sự kiện</h3>' +
          '<p>Sau khi chạy ở phần tử đích, sự kiện <b>nổi bọt</b> lần lượt lên các phần tử cha cho tới gốc tài liệu. Nhờ vậy có thể đặt một hàm lắng nghe ở phần tử cha để xử lý cho mọi phần tử con — kỹ thuật ủy quyền sự kiện, rất tiện khi danh sách con thay đổi liên tục.</p>' +
          '<p><code>event.stopPropagation()</code> dừng việc nổi bọt. Chỉ nên dùng khi thật cần, vì các phần tử cha sẽ không còn biết sự kiện đã xảy ra.</p>',
      },
    ],
  },
  {
    key: 'api',
    title: 'Chương 5: Làm việc với API',
    week: 6,
    objectives: [
      [BloomLevel.UNDERSTAND, 'Giải thích vì sao lời gọi mạng trong JavaScript là bất đồng bộ'],
      [BloomLevel.APPLY, 'Vận dụng fetch và async/await để tải dữ liệu JSON và hiển thị lên trang'],
    ],
    lessons: [
      {
        title: 'Gọi API với fetch',
        content:
          '<h3>Bất đồng bộ</h3>' +
          '<p>Lời gọi mạng mất thời gian, nên JavaScript không đứng chờ mà chạy tiếp các dòng phía sau. Hàm <code>fetch(url)</code> trả về ngay một <code>Promise</code> — lời hứa sẽ có kết quả sau.</p>' +
          '<h3>async và await</h3>' +
          '<p>Trong hàm <code>async</code>, từ khóa <code>await</code> tạm dừng hàm cho tới khi Promise hoàn tất. Đọc dữ liệu cần hai bước chờ: chờ phản hồi, rồi chờ <code>response.json()</code> phân tích phần thân thành đối tượng JavaScript.</p>' +
          '<h3>Kiểm tra lỗi</h3>' +
          '<p><code>fetch</code> chỉ báo lỗi khi mất mạng. Máy chủ trả mã lỗi như 404 hay 500 vẫn được coi là có phản hồi, nên phải tự kiểm tra <code>response.ok</code> trước khi dùng dữ liệu. Mã 404 nghĩa là không tìm thấy tài nguyên; mã 500 nghĩa là máy chủ gặp lỗi.</p>' +
          '<p>Dữ liệu trao đổi thường ở dạng JSON. <code>JSON.stringify</code> đổi đối tượng thành chuỗi để gửi đi, còn <code>JSON.parse</code> đổi chuỗi nhận được thành đối tượng.</p>',
      },
    ],
  },
  {
    key: 'review',
    title: 'Chương 6: Ôn tập và đồ án cuối kỳ',
    week: 8,
    lessons: [
      {
        title: 'Hướng dẫn đồ án cuối kỳ (đang soạn)',
        status: LessonStatus.DRAFT,
        content: '<p>Nội dung đang được giáo viên soạn — bản nháp này học viên chưa nhìn thấy.</p>',
      },
    ],
  },
];

// ==============================================================================
// NGÂN HÀNG CÂU HỎI VÀ ĐỀ KIỂM TRA
// ==============================================================================
/**
 * Cách học viên trả lời một câu khi mô phỏng:
 * - mặc định: giỏi hơn thì dễ đúng hơn (câu hỏi tốt);
 * - HARD: gần như cả lớp sai và dồn vào một phương án nhiễu → "Quá khó" + "Nhiều người chọn nhầm";
 * - EASY: gần như cả lớp đúng → "Dễ";
 * - INVERTED: học viên giỏi lại hay sai (câu diễn đạt mập mờ) → "Phân biệt ngược";
 * - FLAT: đúng sai không phụ thuộc năng lực → "Phân biệt kém".
 */
type AnswerPattern = 'HARD' | 'EASY' | 'INVERTED' | 'FLAT';
interface DemoQuestion {
  content: string;
  /** Các lựa chọn; đáp án đúng đánh dấu bằng dấu * ở đầu */
  choices: string[];
  explanation?: string;
  /** Bài học nguồn (tiêu đề) và mục tiêu (thứ tự trong chủ đề của đề, tính từ 0) */
  lesson?: string;
  objective?: number;
  skill?: string;
  /** Độ khó (−2 dễ … 2 khó) */
  difficulty?: number;
  pattern?: AnswerPattern;
  /** Vị trí phương án nhiễu "hút" nhiều người chọn nhất */
  lure?: number;
}
interface DemoQuiz {
  module: string;
  title: string;
  instructions?: string;
  opensInDays: number;
  dueInDays: number;
  durationMinutes?: number;
  maxAttempts?: number;
  status?: ActivityStatus;
  answerReview?: AnswerReviewMode;
  attemptGrading?: AttemptGradingMethod;
  /** Bao nhiêu học viên đã làm (lấy theo thứ tự danh sách); một phần được làm lại nếu đề cho phép */
  takers: number;
  retakers?: number;
  questions: DemoQuestion[];
}

const L_HTML1 = 'Cấu trúc một tài liệu HTML';
const L_HTML2 = 'HTML ngữ nghĩa và khả năng truy cập';
const L_CSS1 = 'Bộ chọn CSS và độ ưu tiên';
const L_CSS2 = 'Bố cục với Flexbox';
const L_JS1 = 'Biến, kiểu dữ liệu và toán tử';
const L_JS2 = 'Hàm và mảng';
const L_DOM1 = 'DOM là gì và cách truy vấn phần tử';
const L_DOM2 = 'Xử lý sự kiện';
const L_API = 'Gọi API với fetch';

const QUIZZES: DemoQuiz[] = [
  {
    module: 'html',
    title: 'Kiểm tra Chương 1: HTML',
    instructions: '<p>10 câu, 15 phút, làm <b>một lượt</b>. Đáp án và lời giải thích hiện sau khi nộp.</p>',
    opensInDays: -26,
    dueInDays: -21,
    durationMinutes: 15,
    answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT,
    takers: 20,
    questions: [
      { content: 'Phần nào của tài liệu HTML chứa thông tin không hiển thị trực tiếp trên trang, như tiêu đề thẻ trình duyệt và bảng mã ký tự?', choices: ['*<head>', '<body>', '<footer>', '<main>'], explanation: 'Phần head chứa title, meta charset, liên kết CSS — những thông tin về trang chứ không phải nội dung hiển thị.', lesson: L_HTML1, objective: 0, skill: 'Cấu trúc HTML', difficulty: -1.2 },
      { content: 'Khai báo <!DOCTYPE html> ở đầu tài liệu có tác dụng gì?', choices: ['*Báo cho trình duyệt hiển thị trang theo chuẩn HTML5', 'Khai báo ngôn ngữ của trang là tiếng Anh', 'Nạp thư viện HTML vào trang', 'Bắt buộc trang phải có CSS'], explanation: 'DOCTYPE không phải là thẻ; nó yêu cầu trình duyệt dùng chế độ chuẩn thay vì chế độ tương thích cũ.', lesson: L_HTML1, objective: 0, skill: 'Cấu trúc HTML', difficulty: -0.4 },
      { content: 'Thẻ HTML nào dùng để tạo liên kết tới trang khác?', choices: ['*<a>', '<link>', '<href>', '<nav>'], explanation: 'Thẻ a kèm thuộc tính href tạo liên kết. Thẻ link dùng trong head để nạp tệp như CSS.', lesson: L_HTML1, objective: 0, skill: 'Cấu trúc HTML', pattern: 'EASY' },
      { content: 'Thuộc tính nào của thẻ <img> giúp trình đọc màn hình mô tả hình ảnh cho người khiếm thị?', choices: ['*alt', 'title', 'src', 'width'], explanation: 'Thuộc tính alt chứa mô tả ảnh; trình đọc màn hình đọc nó và trình duyệt hiện nó khi ảnh không tải được.', lesson: L_HTML2, objective: 1, skill: 'HTML ngữ nghĩa', difficulty: -0.3 },
      { content: 'Thẻ ngữ nghĩa nào đánh dấu nội dung chính và mỗi trang chỉ nên có một phần tử đang hiển thị?', choices: ['*<main>', '<section>', '<article>', '<div>'], explanation: 'Thẻ main bao nội dung chính của trang và chỉ nên có một phần tử main hiển thị; section thì dùng được nhiều lần.', lesson: L_HTML2, objective: 2, skill: 'HTML ngữ nghĩa', pattern: 'HARD', lure: 1 },
      { content: 'Những thẻ nào sau đây là thẻ ngữ nghĩa? (Chọn tất cả đáp án đúng)', choices: ['*<header>', '*<article>', '<div>', '<span>'], explanation: 'header và article nói lên ý nghĩa của nội dung; div và span chỉ là hộp không mang ý nghĩa.', lesson: L_HTML2, objective: 1, skill: 'HTML ngữ nghĩa', difficulty: 0.2 },
      { content: 'Để nhóm các nội dung cùng chủ đề trong trang, nên dùng thẻ nào?', choices: ['*<section>', '<article>', '<div>', '<aside>'], explanation: 'Thẻ section đánh dấu một phần nội dung theo chủ đề. Câu hỏi này diễn đạt còn chung chung nên dễ nhầm với article.', lesson: L_HTML2, objective: 2, skill: 'HTML ngữ nghĩa', pattern: 'INVERTED', lure: 1 },
      { content: 'Thẻ nào tạo danh sách có thứ tự (đánh số)?', choices: ['*<ol>', '<ul>', '<li>', '<dl>'], explanation: 'ol là danh sách có thứ tự, ul là danh sách không thứ tự, li là từng mục trong danh sách.', lesson: L_HTML1, objective: 0, skill: 'Cấu trúc HTML', difficulty: -0.8 },
      { content: 'Thuộc tính lang trên thẻ <html> có tác dụng gì?', choices: ['*Cho trình đọc màn hình và công cụ tìm kiếm biết ngôn ngữ của nội dung', 'Tự động dịch trang sang ngôn ngữ đó', 'Đổi phông chữ của trang', 'Bật bảng mã UTF-8'], explanation: 'lang giúp trình đọc màn hình chọn đúng giọng đọc và giúp công cụ tìm kiếm hiểu ngôn ngữ; nó không dịch trang.', lesson: L_HTML1, objective: 1, skill: 'HTML ngữ nghĩa', difficulty: 0.5 },
      { content: 'Phần tử nào sau đây mặc định là phần tử nội dòng?', choices: ['*<span>', '<div>', '<p>', '<section>'], explanation: 'span chỉ chiếm vừa đủ nội dung và nằm chung dòng; div, p, section là phần tử khối.', lesson: L_HTML1, objective: 0, skill: 'Cấu trúc HTML', pattern: 'FLAT' },
    ],
  },
  {
    module: 'css',
    title: 'Kiểm tra Chương 2: CSS và Flexbox',
    instructions: '<p>8 câu, 15 phút. Được làm <b>2 lượt</b>, hệ thống lấy điểm cao nhất.</p>',
    opensInDays: -18,
    dueInDays: -12,
    durationMinutes: 15,
    maxAttempts: 2,
    answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT,
    takers: 20,
    retakers: 7,
    questions: [
      { content: 'Bộ chọn nào chọn mọi phần tử có lớp là "the"?', choices: ['*.the', '#the', 'the', '*the'], explanation: 'Bộ chọn lớp bắt đầu bằng dấu chấm; dấu thăng là bộ chọn id.', lesson: L_CSS1, objective: 0, skill: 'Bộ chọn CSS', difficulty: -1.3 },
      { content: 'Khi nhiều quy tắc cùng đặt màu chữ cho một phần tử, bộ chọn nào có độ ưu tiên cao nhất?', choices: ['*Bộ chọn id', 'Bộ chọn lớp', 'Bộ chọn thẻ', 'Bộ chọn viết đầu tiên trong tệp'], explanation: 'id thắng lớp, lớp thắng thẻ; chỉ khi độ ưu tiên bằng nhau thì quy tắc viết sau mới thắng.', lesson: L_CSS1, objective: 0, skill: 'Bộ chọn CSS', difficulty: -0.2 },
      { content: 'Thứ tự các lớp của mô hình hộp tính từ trong ra ngoài là gì?', choices: ['*Nội dung, padding, border, margin', 'Nội dung, margin, border, padding', 'Padding, nội dung, margin, border', 'Border, padding, nội dung, margin'], explanation: 'Từ trong ra: nội dung, khoảng đệm padding, viền border, rồi khoảng cách margin với phần tử khác.', lesson: L_CSS1, objective: 2, skill: 'Mô hình hộp', difficulty: 0.1 },
      { content: 'Trong Flexbox với hướng mặc định, thuộc tính nào căn các mục theo trục chính?', choices: ['*justify-content', 'align-items', 'flex-wrap', 'order'], explanation: 'justify-content căn theo trục chính; align-items căn theo trục phụ.', lesson: L_CSS2, objective: 1, skill: 'Flexbox', difficulty: 0.6, lure: 1 },
      { content: 'Những đơn vị nào là đơn vị tương đối? (Chọn tất cả đáp án đúng)', choices: ['*rem', '*em', '*%', 'px'], explanation: 'rem, em và % phụ thuộc vào cỡ chữ hoặc phần tử cha; px là đơn vị tuyệt đối.', lesson: L_CSS1, objective: 2, skill: 'Mô hình hộp', difficulty: 0.5 },
      { content: 'Thuộc tính display: flex cần đặt cho phần tử nào?', choices: ['*Phần tử cha chứa các mục cần dàn', 'Từng phần tử con', 'Phần tử body', 'Phần tử html'], explanation: 'Đặt display: flex cho phần tử cha; các con trực tiếp tự trở thành mục flex.', lesson: L_CSS2, objective: 1, skill: 'Flexbox', difficulty: -0.4 },
      { content: 'Thuộc tính nào đặt khoảng cách giữa các mục flex mà không cần dùng margin?', choices: ['*gap', 'space', 'padding', 'flex-grow'], explanation: 'gap tạo khoảng cách đều giữa các mục, không thêm khoảng thừa ở hai đầu.', lesson: L_CSS2, objective: 1, skill: 'Flexbox', difficulty: -0.6 },
      { content: 'Với box-sizing: border-box, giá trị width của phần tử bao gồm những gì?', choices: ['*Nội dung, padding và border', 'Chỉ phần nội dung', 'Nội dung và margin', 'Nội dung, padding, border và margin'], explanation: 'border-box gộp padding và border vào width nên hộp giữ đúng kích thước đã đặt; margin luôn nằm ngoài.', lesson: L_CSS1, objective: 2, skill: 'Mô hình hộp', difficulty: 0.9, lure: 1 },
    ],
  },
  {
    module: 'js',
    title: 'Kiểm tra Chương 3: JavaScript cơ bản',
    instructions: '<p>10 câu, 20 phút, làm một lượt.</p>',
    opensInDays: -9,
    dueInDays: 3,
    durationMinutes: 20,
    answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT,
    takers: 9,
    questions: [
      { content: 'Từ khóa nào khai báo một biến không được gán lại?', choices: ['*const', 'let', 'var', 'static'], explanation: 'const giữ tên biến trỏ tới cùng một giá trị; let cho phép gán lại.', lesson: L_JS1, objective: 1, skill: 'Biến và kiểu dữ liệu', difficulty: -1.1 },
      { content: 'Biểu thức typeof null trả về giá trị nào?', choices: ['*"object"', '"null"', '"undefined"', '"number"'], explanation: 'Đây là một lỗi lịch sử của ngôn ngữ được giữ lại để không làm hỏng các trang cũ.', lesson: L_JS1, objective: 0, skill: 'Biến và kiểu dữ liệu', difficulty: 1.1, lure: 1 },
      { content: 'Toán tử nào so sánh cả giá trị lẫn kiểu dữ liệu?', choices: ['*===', '==', '=', '!='], explanation: '=== không tự chuyển kiểu nên "5" === 5 là sai.', lesson: L_JS1, objective: 0, skill: 'Biến và kiểu dữ liệu', difficulty: -0.7 },
      { content: 'Phương thức nào thêm một phần tử vào cuối mảng?', choices: ['*push', 'pop', 'shift', 'map'], explanation: 'push thêm vào cuối và làm thay đổi chính mảng đó.', lesson: L_JS2, objective: 2, skill: 'Mảng và hàm', difficulty: -0.9 },
      { content: 'Thuộc tính nào cho biết số phần tử của một mảng?', choices: ['*length', 'size', 'count', 'index'], explanation: 'length trả về số phần tử; chỉ số cuối cùng là length − 1.', lesson: L_JS2, objective: 2, skill: 'Mảng và hàm', pattern: 'EASY' },
      { content: 'Phương thức map của mảng trả về gì?', choices: ['*Một mảng mới cùng độ dài, mảng gốc không đổi', 'Chính mảng gốc sau khi đã sửa', 'Phần tử đầu tiên thỏa điều kiện', 'Một giá trị duy nhất gộp từ cả mảng'], explanation: 'map tạo mảng mới gồm kết quả biến đổi từng phần tử; find trả về một phần tử, reduce gộp thành một giá trị.', lesson: L_JS2, objective: 2, skill: 'Mảng và hàm', difficulty: 0.3 },
      { content: 'Những giá trị nào được coi là sai (falsy) trong điều kiện? (Chọn tất cả đáp án đúng)', choices: ['*0', '*"" (chuỗi rỗng)', '*null', '"0" (chuỗi chứa số 0)'], explanation: 'Chuỗi "0" không rỗng nên được coi là đúng; 0, chuỗi rỗng và null là falsy.', lesson: L_JS1, objective: 0, skill: 'Biến và kiểu dữ liệu', difficulty: 0.8 },
      { content: 'Hàm mũi tên const binh = (x) => x * x trả về gì khi gọi binh(4)?', choices: ['*16', '8', 'undefined', 'Báo lỗi vì thiếu return'], explanation: 'Thân hàm chỉ có một biểu thức nên kết quả của biểu thức được trả về mà không cần viết return.', lesson: L_JS2, objective: 2, skill: 'Mảng và hàm', difficulty: 0.0 },
      { content: 'Cú pháp nào chèn giá trị của biến ten vào chuỗi mẫu?', choices: ['*`Xin chào ${ten}`', '"Xin chào ${ten}"', "'Xin chào' + {ten}", '`Xin chào #{ten}`'], explanation: 'Chuỗi mẫu viết trong dấu nháy ngược và chèn biểu thức bằng ${...}.', lesson: L_JS1, objective: 0, skill: 'Biến và kiểu dữ liệu', difficulty: -0.2 },
      { content: 'Biến khai báo bằng let bên trong một cặp ngoặc nhọn có thể dùng ở đâu?', choices: ['*Chỉ bên trong cặp ngoặc nhọn đó', 'Ở mọi nơi trong tệp', 'Ở mọi hàm trong chương trình', 'Chỉ ở dòng khai báo'], explanation: 'let và const có phạm vi khối: biến chỉ tồn tại trong khối nơi nó được khai báo.', lesson: L_JS1, objective: 1, skill: 'Biến và kiểu dữ liệu', difficulty: 0.4 },
    ],
  },
  {
    module: 'dom',
    title: 'Kiểm tra Chương 4: DOM và sự kiện',
    instructions: '<p>6 câu, 10 phút. Đề đang mở — mới có vài bạn làm nên trang Phân tích đề sẽ báo chưa đủ dữ liệu.</p>',
    opensInDays: -1,
    dueInDays: 6,
    durationMinutes: 10,
    maxAttempts: 2,
    takers: 3,
    questions: [
      { content: 'document.querySelector(".nut") trả về gì?', choices: ['*Phần tử đầu tiên có lớp "nut", hoặc null nếu không có', 'Mọi phần tử có lớp "nut"', 'Phần tử có id là "nut"', 'Một chuỗi HTML'], explanation: 'querySelector trả về phần tử đầu tiên khớp bộ chọn; querySelectorAll mới trả về tất cả.', lesson: L_DOM1, objective: 1, skill: 'Truy vấn DOM', difficulty: -0.5 },
      { content: 'Cách nào đăng ký hàm xuLy chạy khi người dùng bấm vào phần tử nut?', choices: ['*nut.addEventListener("click", xuLy)', 'nut.onEvent("click", xuLy)', 'nut.listen(xuLy)', 'click(nut, xuLy)'], explanation: 'addEventListener nhận tên sự kiện và hàm xử lý; một phần tử có thể có nhiều hàm lắng nghe.', lesson: L_DOM2, objective: 1, skill: 'Sự kiện', difficulty: -0.8 },
      { content: 'Vì sao nên dùng textContent thay cho innerHTML khi hiển thị dữ liệu người dùng nhập?', choices: ['*textContent hiển thị nguyên văn nên không chạy mã độc chèn trong dữ liệu', 'textContent chạy nhanh gấp đôi', 'innerHTML không hỗ trợ tiếng Việt', 'innerHTML chỉ dùng được một lần'], explanation: 'innerHTML phân tích chuỗi thành HTML nên dữ liệu chứa thẻ script hay thuộc tính sự kiện có thể chạy mã độc.', lesson: L_DOM1, objective: 1, skill: 'Truy vấn DOM', difficulty: 0.4 },
      { content: 'event.preventDefault() dùng để làm gì?', choices: ['*Chặn hành vi mặc định của trình duyệt, ví dụ tải lại trang khi gửi biểu mẫu', 'Dừng việc sự kiện nổi bọt lên phần tử cha', 'Gỡ hàm lắng nghe sự kiện', 'Xóa phần tử khỏi trang'], explanation: 'preventDefault chặn hành vi mặc định; dừng nổi bọt là việc của stopPropagation.', lesson: L_DOM2, objective: 2, skill: 'Sự kiện', difficulty: 0.3, lure: 1 },
      { content: 'classList.toggle("mo") làm gì với phần tử?', choices: ['*Thêm lớp "mo" nếu chưa có, bỏ lớp nếu đang có', 'Luôn thêm lớp "mo"', 'Xóa mọi lớp của phần tử', 'Đổi tên lớp thành "mo"'], explanation: 'toggle bật tắt một lớp, tiện cho các trạng thái mở/đóng.', lesson: L_DOM1, objective: 1, skill: 'Truy vấn DOM', difficulty: -0.3 },
      { content: 'Khi bấm vào một nút nằm trong thẻ div, sự kiện click chạy theo thứ tự nào ở giai đoạn nổi bọt?', choices: ['*Từ nút lên div rồi lên các phần tử cha', 'Từ gốc tài liệu xuống div rồi tới nút', 'Chỉ chạy ở nút', 'Chạy ở div trước rồi mới tới nút'], explanation: 'Sau khi chạy ở phần tử đích, sự kiện nổi bọt lần lượt lên các phần tử cha.', lesson: L_DOM2, objective: 2, skill: 'Sự kiện', difficulty: 0.7 },
    ],
  },
  {
    module: 'api',
    title: 'Kiểm tra Chương 5: API (đang soạn)',
    opensInDays: 9,
    dueInDays: 14,
    durationMinutes: 10,
    status: ActivityStatus.DRAFT,
    takers: 0,
    questions: [
      { content: 'Hàm fetch(url) trả về ngay giá trị gì?', choices: ['*Một Promise', 'Dữ liệu JSON', 'Một chuỗi văn bản', 'undefined'], explanation: 'fetch trả về Promise; phải chờ nó hoàn tất mới có phản hồi.', lesson: L_API, objective: 0, skill: 'Gọi API' },
      { content: 'Mã trạng thái 404 nghĩa là gì?', choices: ['*Không tìm thấy tài nguyên', 'Máy chủ gặp lỗi', 'Yêu cầu thành công', 'Chưa đăng nhập'], explanation: '404 là không tìm thấy; 500 là máy chủ lỗi; 200 là thành công.', lesson: L_API, objective: 0, skill: 'Gọi API' },
      { content: 'Hàm nào đổi một chuỗi JSON thành đối tượng JavaScript?', choices: ['*JSON.parse', 'JSON.stringify', 'JSON.toObject', 'Object.fromJSON'], explanation: 'parse đổi chuỗi thành đối tượng; stringify làm ngược lại.', lesson: L_API, objective: 1, skill: 'Gọi API' },
    ],
  },
];

/** Câu hỏi có sẵn trong ngân hàng nhưng chưa dùng trong đề nào (một số chưa có lời giải thích / mục tiêu) */
const SPARE_QUESTIONS: (DemoQuestion & { module: string })[] = [
  { module: 'html', content: 'Thẻ nào chứa nhóm liên kết điều hướng chính của trang?', choices: ['*<nav>', '<menu>', '<header>', '<aside>'], explanation: 'nav đánh dấu khối điều hướng chính.', lesson: L_HTML2, objective: 2 },
  { module: 'html', content: 'Ảnh chỉ dùng để trang trí nên đặt thuộc tính alt như thế nào?', choices: ['*alt="" (để rỗng)', 'Bỏ hẳn thuộc tính alt', 'alt="ảnh"', 'alt="trang trí"'], lesson: L_HTML2, objective: 1 },
  { module: 'css', content: 'Thuộc tính nào cho phép các mục flex xuống dòng khi không đủ chỗ?', choices: ['*flex-wrap', 'flex-flow-break', 'overflow', 'white-space'], explanation: 'flex-wrap: wrap cho phép xuống dòng.', lesson: L_CSS2, objective: 1 },
  { module: 'css', content: 'Kiểu viết ở đâu thắng mọi bộ chọn trong tệp CSS?', choices: ['*Trong thuộc tính style của chính phần tử', 'Ở đầu tệp CSS', 'Trong bộ chọn thẻ', 'Trong bộ chọn *'], lesson: L_CSS1 },
  { module: 'js', content: 'Phương thức nào trả về phần tử đầu tiên thỏa điều kiện trong mảng?', choices: ['*find', 'filter', 'map', 'reduce'], explanation: 'find trả về một phần tử hoặc undefined; filter trả về mảng.', lesson: L_JS2, objective: 2 },
  { module: 'js', content: 'Những phương thức nào KHÔNG làm thay đổi mảng gốc? (Chọn tất cả đáp án đúng)', choices: ['*map', '*filter', 'push', '*find'], lesson: L_JS2, objective: 2 },
  { module: 'dom', content: 'Kỹ thuật đặt một hàm lắng nghe ở phần tử cha để xử lý cho mọi phần tử con gọi là gì?', choices: ['*Ủy quyền sự kiện', 'Chặn sự kiện', 'Sao chép sự kiện', 'Gộp sự kiện'], explanation: 'Nhờ sự kiện nổi bọt, phần tử cha nhận được sự kiện của các con.', lesson: L_DOM2, objective: 2 },
  { module: 'api', content: 'Trước khi dùng dữ liệu từ fetch cần kiểm tra thuộc tính nào để biết máy chủ có trả lỗi không?', choices: ['*response.ok', 'response.done', 'response.error', 'response.valid'], lesson: L_API, objective: 1 },
];

// ==============================================================================
// BÀI TẬP
// ==============================================================================
interface DemoAssignment {
  module: string;
  title: string;
  description: string;
  maxScore: number;
  opensInDays: number;
  dueInDays: number;
  status?: ActivityStatus;
  allowLate?: boolean;
  /** Số học viên đã nộp, trong đó bao nhiêu bài đã chấm và bao nhiêu bài nộp trễ */
  submitted: number;
  graded: number;
  late?: number;
}
const ASSIGNMENTS: DemoAssignment[] = [
  { module: 'html', title: 'Bài tập 1: Trang giới thiệu cá nhân', description: '<p>Dựng trang giới thiệu bản thân bằng HTML ngữ nghĩa.</p><ul><li>Có <b>header</b>, <b>main</b> và <b>footer</b>.</li><li>Ít nhất một ảnh có mô tả <code>alt</code> và một danh sách.</li></ul>', maxScore: 10, opensInDays: -27, dueInDays: -20, allowLate: true, submitted: 18, graded: 18, late: 2 },
  { module: 'css', title: 'Bài tập 2: Bố cục trang tin tức bằng Flexbox', description: '<p>Dàn thanh điều hướng và lưới 3 thẻ bài viết bằng Flexbox, có khoảng cách bằng <code>gap</code>.</p>', maxScore: 10, opensInDays: -19, dueInDays: -11, allowLate: true, submitted: 17, graded: 11, late: 3 },
  { module: 'js', title: 'Bài tập 3: Máy tính bỏ túi', description: '<p>Viết các hàm cộng, trừ, nhân, chia và một hàm tính trung bình của mảng số. Nộp mã kèm vài dòng giải thích.</p>', maxScore: 10, opensInDays: -6, dueInDays: 4, submitted: 7, graded: 0 },
  { module: 'dom', title: 'Bài tập 4: Danh sách việc cần làm', description: '<p>Thêm, đánh dấu hoàn thành và xóa việc cần làm; dùng ủy quyền sự kiện cho danh sách.</p>', maxScore: 20, opensInDays: 2, dueInDays: 12, submitted: 0, graded: 0 },
  { module: 'api', title: 'Bài tập 5: Hiển thị dữ liệu từ API (đang soạn)', description: '<p>Bản nháp — học viên chưa nhìn thấy.</p>', maxScore: 10, opensInDays: 10, dueInDays: 20, status: ActivityStatus.DRAFT, submitted: 0, graded: 0 },
];

const SUBMISSION_TEXTS = [
  '<p>Em đã hoàn thành đủ các yêu cầu. Phần khó nhất với em là chọn đúng thẻ cho từng khu vực.</p>',
  '<p>Bài làm của em. Em có thêm phần chân trang và kiểm tra lại bằng công cụ của trình duyệt.</p>',
  '<p>Em nộp bài. Có một chỗ em chưa chắc, mong thầy góp ý thêm ạ.</p>',
  '<p>Em làm theo hướng dẫn trong bài học và thử trên cả điện thoại.</p>',
];
const feedbackFor = (ratio: number) =>
  ratio >= 0.85
    ? '<p>Bài làm tốt, cấu trúc rõ ràng. Tiếp tục phát huy nhé.</p>'
    : ratio >= 0.65
      ? '<p>Đạt yêu cầu. Em xem lại phần đặt tên và chú ý trình bày mã cho dễ đọc hơn.</p>'
      : '<p>Bài còn thiếu một số yêu cầu. Em xem lại bài học của chương và nộp bản sửa nếu còn hạn.</p>';

// ==============================================================================
// DỌN DỮ LIỆU DEMO CŨ
// ==============================================================================
async function removeDemo() {
  const course = await prisma.course.findUnique({ where: { courseCode: CODE }, select: { id: true } });
  if (course) {
    // Dữ liệu học tập giữ khóa ngoại Restrict (CS-63) → xóa theo thứ tự phụ thuộc trước khi xóa khóa học
    await prisma.gradeHistory.deleteMany({ where: { gradeItem: { courseId: course.id } } });
    await prisma.grade.deleteMany({ where: { gradeItem: { courseId: course.id } } });
    await prisma.submission.deleteMany({ where: { assignment: { courseId: course.id } } });
    await prisma.quizAttempt.deleteMany({ where: { quiz: { courseId: course.id } } });
    await prisma.course.delete({ where: { id: course.id } });
  }
  const sets = await prisma.questionSet.findMany({ where: { name: SET_NAME }, select: { id: true } });
  for (const set of sets) {
    try {
      await prisma.questionBank.deleteMany({ where: { setId: set.id } });
    } catch {
      // Câu hỏi demo đã được đưa vào đề của khóa học khác → chỉ ẩn đi, không phá đề đó
      await prisma.questionBank.updateMany({ where: { setId: set.id }, data: { status: 'RETIRED', setId: null } });
    }
    await prisma.questionSet.delete({ where: { id: set.id } });
  }
  return Boolean(course);
}

// ==============================================================================
// TẠO DỮ LIỆU
// ==============================================================================
async function seedAccounts() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  // Tài khoản dùng chung với bộ seed chính: đã có thì giữ nguyên
  const teacher = await prisma.user.upsert({
    where: { email: TEACHER_EMAIL },
    update: {},
    create: { email: TEACHER_EMAIL, fullName: 'ThS. Nguyễn Văn A', passwordHash, role: UserRole.TEACHER, status: UserStatus.ACTIVE },
  });
  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {},
    create: { email: ADMIN_EMAIL, fullName: 'Quản trị viên', passwordHash, role: UserRole.ADMIN, status: UserStatus.ACTIVE },
  });

  const students: DemoStudent[] = [];
  for (const [index, name] of STUDENT_NAMES.entries()) {
    const email = `demo${String(index + 1).padStart(2, '0')}@classroomhub.edu.vn`;
    const data = { fullName: name, passwordHash, role: UserRole.STUDENT, status: UserStatus.ACTIVE };
    const user = await prisma.user.upsert({ where: { email }, update: data, create: { email, ...data } });
    // Năng lực trải đều −1,7 … 1,7 nhưng xáo theo một hoán vị cố định để không trùng thứ tự tên
    students.push({ id: user.id, name, ability: -1.7 + ((index * 7) % 20) * 0.18 });
  }
  return { teacherId: teacher.id, students };
}

async function main() {
  // CS-41: dữ liệu mẫu có mật khẩu công khai trong repo và xóa / tạo lại các khóa học mẫu → không bao giờ chạy trên production.
  // Tài khoản quản trị viên thật: `npm run admin:create` (đọc ADMIN_EMAIL / ADMIN_PASSWORD từ biến môi trường).
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ Từ chối chạy seed khi NODE_ENV=production. Dùng "npm run admin:create" để tạo tài khoản quản trị viên.');
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes('--remove')) {
    const removed = await removeDemo();
    console.log(removed ? `🧹 Đã gỡ lớp demo ${CODE}.` : `ℹ️  Không có lớp demo ${CODE} để gỡ.`);
    return;
  }

  console.log('🌱 Tạo dữ liệu demo...');
  if (await removeDemo()) console.log(`🧹 Đã xóa lớp demo ${CODE} cũ`);

  const { teacherId, students } = await seedAccounts();

  // ---------------- Khóa học + ghi danh ----------------
  const course = await prisma.course.create({
    data: {
      courseCode: CODE,
      name: 'Lập trình Web cơ bản (lớp demo)',
      description: 'Lớp demo 20 học viên với đầy đủ nội dung, bài tập, đề kiểm tra và số liệu để thử mọi tính năng, kể cả các tính năng AI.',
      status: CourseStatus.ACTIVE,
      ownerId: teacherId,
    },
  });
  await prisma.enrollment.createMany({
    data: students.map((s, i) => ({ courseId: course.id, studentId: s.id, status: EnrollmentStatus.ACTIVE, joinedAt: daysFromNow(-27 + (i % 3)) })),
  });

  // ---------------- Chủ đề, bài học, mục tiêu ----------------
  const moduleIds = new Map<string, bigint>();
  const lessonIds = new Map<string, bigint>();
  const lessonCountByModule = new Map<string, number>();
  const objectiveIds = new Map<string, bigint[]>();
  const publishedLessons: { id: bigint; week: number }[] = [];

  for (const [mIndex, m] of MODULES.entries()) {
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: m.title, orderIndex: mIndex + 1, isDefault: mIndex === 0 },
    });
    moduleIds.set(m.key, mod.id);
    lessonCountByModule.set(m.key, m.lessons.length);

    for (const [lIndex, l] of m.lessons.entries()) {
      const type = l.type ?? LessonType.PAGE;
      const status = l.status ?? LessonStatus.PUBLISHED;
      // Cùng hàm kiểm tra / làm sạch HTML với API → dữ liệu demo hợp lệ như dữ liệu tạo từ giao diện
      const fields = buildLessonFields(type, { title: l.title, content: l.content, description: l.description, externalUrl: l.externalUrl });
      const lesson = await prisma.lesson.create({
        data: {
          moduleId: mod.id,
          createdBy: teacherId,
          type,
          ...fields,
          settings: fields.settings as Prisma.InputJsonValue,
          orderIndex: lIndex + 1,
          status,
          publishedAt: status === LessonStatus.PUBLISHED ? daysFromNow(-28 + (m.week ?? 1) * 5) : null,
        },
      });
      lessonIds.set(l.title, lesson.id);
      if (status === LessonStatus.PUBLISHED && type !== LessonType.LABEL) publishedLessons.push({ id: lesson.id, week: m.week ?? 0 });
      if (l.file) {
        await prisma.resource.create({
          data: {
            parentType: ResourceParent.LESSON,
            lessonId: lesson.id,
            uploadedBy: teacherId,
            fileName: l.file.fileName,
            storageKey: `raw:classroom-hub/seed/${CODE.toLowerCase()}/${l.file.fileName}`,
            fileSizeBytes: BigInt(l.file.sizeKb * 1024),
            mimeType: l.file.mimeType,
          },
        });
      }
    }

    const ids: bigint[] = [];
    for (const [oIndex, [bloomLevel, content]] of (m.objectives ?? []).entries()) {
      const objective = await prisma.learningObjective.create({
        data: { moduleId: mod.id, content, bloomLevel, orderIndex: oIndex, createdBy: teacherId },
      });
      ids.push(objective.id);
    }
    objectiveIds.set(m.key, ids);
  }

  // ---------------- Tiến độ học: học viên chăm hơn thì hoàn thành nhiều bài hơn ----------------
  const currentWeek = 5;
  const progressRows: { lessonId: bigint; studentId: bigint; isCompleted: boolean; completedAt: Date }[] = [];
  for (const s of students) {
    const diligence = Math.min(1, Math.max(0.25, 0.62 + s.ability * 0.24));
    for (const lesson of publishedLessons) {
      if (lesson.week > currentWeek) continue;
      if (random() < diligence) {
        progressRows.push({ lessonId: lesson.id, studentId: s.id, isCompleted: true, completedAt: daysFromNow(-28 + lesson.week * 6 + Math.floor(random() * 3)) });
      }
    }
  }
  await prisma.lessonProgress.createMany({ data: progressRows });

  // ---------------- Ngân hàng câu hỏi + nhãn kỹ năng ----------------
  const set = await prisma.questionSet.create({ data: { ownerId: teacherId, name: SET_NAME } });
  const skillIds = new Map<string, bigint>();
  const skillOf = async (name: string) => {
    if (!skillIds.has(name)) {
      const skill = await prisma.learningSkill.create({ data: { courseId: course.id, name, key: name.toLocaleLowerCase('vi') } });
      skillIds.set(name, skill.id);
    }
    return { id: skillIds.get(name)!.toString(), name };
  };
  const createQuestion = async (q: DemoQuestion, moduleKey: string) => {
    const choices = q.choices.map((raw, i) => ({ content: raw.replace(/^\*/, ''), isCorrect: raw.startsWith('*'), orderIndex: i + 1 }));
    const correct = choices.filter((c) => c.isCorrect).length;
    return prisma.questionBank.create({
      data: {
        ownerId: teacherId,
        setId: set.id,
        content: q.content,
        questionType: correct > 1 ? QuestionType.MULTIPLE : QuestionType.SINGLE,
        defaultScore: dec(1),
        explanation: q.explanation ?? null,
        sourceLessonId: q.lesson ? (lessonIds.get(q.lesson) ?? null) : null,
        objectiveId: q.objective !== undefined ? (objectiveIds.get(moduleKey)?.[q.objective] ?? null) : null,
        choices: { create: choices },
      },
      include: { choices: { orderBy: { orderIndex: 'asc' } } },
    });
  };
  for (const q of SPARE_QUESTIONS) await createQuestion(q, q.module);

  // ---------------- Đề kiểm tra + lượt làm của lớp ----------------
  const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
  let attemptCount = 0;
  let questionCount = SPARE_QUESTIONS.length;

  for (const quizDef of QUIZZES) {
    const status = quizDef.status ?? ActivityStatus.PUBLISHED;
    const method = quizDef.attemptGrading ?? AttemptGradingMethod.HIGHEST;
    const openAt = daysFromNow(quizDef.opensInDays);
    const dueAt = daysFromNow(quizDef.dueInDays);
    const quiz = await prisma.quiz.create({
      data: {
        courseId: course.id,
        moduleId: moduleIds.get(quizDef.module)!,
        createdBy: teacherId,
        title: quizDef.title,
        instructions: quizDef.instructions ? sanitizeRichHtml(quizDef.instructions) : null,
        openAt,
        dueAt,
        durationMinutes: quizDef.durationMinutes ?? null,
        maxAttempts: quizDef.maxAttempts ?? 1,
        scoringEnabled: true,
        answerReview: quizDef.answerReview ?? AnswerReviewMode.NEVER,
        attemptGrading: method,
        status,
        publishedAt: status === ActivityStatus.PUBLISHED ? new Date(Math.min(Date.now(), openAt.getTime())) : null,
      },
    });

    const items: {
      id: bigint;
      orderIndex: number;
      def: DemoQuestion;
      snapshot: Prisma.InputJsonObject;
      correctIds: bigint[];
      wrongIds: bigint[];
    }[] = [];
    for (const [index, def] of quizDef.questions.entries()) {
      const question = await createQuestion(def, quizDef.module);
      questionCount++;
      // Snapshot giống QuizService.buildSnapshot, kèm lời giải thích và nhãn kỹ năng
      const snapshot: Prisma.InputJsonObject = {
        questionId: question.id.toString(),
        questionKey: question.questionKey,
        version: question.version,
        content: question.content,
        questionType: question.questionType,
        defaultScore: '1.00',
        ...(question.explanation ? { explanation: question.explanation } : {}),
        ...(def.skill ? { skill: await skillOf(def.skill) } : {}),
        choices: question.choices.map((c) => ({ id: c.id.toString(), content: c.content, isCorrect: c.isCorrect, orderIndex: c.orderIndex })),
      };
      const quizQuestion = await prisma.quizQuestion.create({
        data: { quizId: quiz.id, questionId: question.id, orderIndex: index + 1, maxScore: dec(1), questionSnapshot: snapshot },
      });
      items.push({
        id: quizQuestion.id,
        orderIndex: index + 1,
        def,
        snapshot,
        correctIds: question.choices.filter((c) => c.isCorrect).map((c) => c.id),
        wrongIds: question.choices.filter((c) => !c.isCorrect).map((c) => c.id),
      });
    }
    const total = dec(items.length);
    const gradeItem = await prisma.gradeItem.create({
      data: { courseId: course.id, category: GradeCategory.QUIZ, quizId: quiz.id, maxScore: status === ActivityStatus.PUBLISHED ? total : dec(0) },
    });

    /** Một học viên trả lời một câu: đúng hay sai và chọn những phương án nào */
    const answer = (item: (typeof items)[number], ability: number) => {
      const { def } = item;
      const p =
        def.pattern === 'EASY'
          ? // Cả lớp làm đúng, trừ bạn yếu nhất
            ability < -1.6
            ? 0
            : 1
          : def.pattern === 'HARD'
            ? 0.1 + (ability > 1 ? 0.15 : 0)
            : def.pattern === 'INVERTED'
              ? ability > 0.5
                ? 0.12
                : ability < -0.5
                  ? 0.88
                  : 0.5
              : def.pattern === 'FLAT'
                ? // Đúng / sai xen kẽ theo thứ hạng năng lực → nhóm giỏi và nhóm yếu làm đúng ngang nhau
                  Math.round((ability + 1.7) / 0.18) % 2 === 0
                  ? 1
                  : 0
                : sigmoid(1.7 * (ability + 1.0 - (def.difficulty ?? 0)));
      // Thỉnh thoảng học viên yếu bỏ trống câu hỏi (trừ các câu đã cài sẵn kết quả)
      if (!def.pattern && ability < -0.8 && random() < 0.05) return { isCorrect: false, chosen: [] as bigint[] };
      if (random() < p) return { isCorrect: true, chosen: item.correctIds };
      if (item.correctIds.length > 1) {
        // Câu nhiều đáp án: chọn thiếu một đáp án đúng hoặc thêm một phương án sai
        return random() < 0.5
          ? { isCorrect: false, chosen: item.correctIds.slice(0, -1) }
          : { isCorrect: false, chosen: [...item.correctIds.slice(0, 2), item.wrongIds[0]].filter(Boolean) };
      }
      // Phương án nhiễu "hút" được chọn khoảng 70% số lần sai; def.lure là vị trí trong danh sách lựa chọn
      const lureId = def.lure !== undefined ? item.wrongIds[def.lure - 1] : undefined;
      const wrong = lureId !== undefined && random() < 0.7 ? lureId : item.wrongIds[Math.floor(random() * item.wrongIds.length)];
      return { isCorrect: false, chosen: [wrong] };
    };

    const takers = students.slice(0, quizDef.takers);
    const scoresByStudent = new Map<bigint, Prisma.Decimal[]>();
    const windowDays = Math.max(1, Math.min(0, quizDef.dueInDays) - quizDef.opensInDays);
    const takeAttempt = async (s: DemoStudent, attemptNumber: number, ability: number, startedAt: Date) => {
      const submittedAt = new Date(startedAt.getTime() + Math.round((quizDef.durationMinutes ?? 15) * (0.5 + random() * 0.45)) * 60_000);
      const answers = items.map((item) => ({ item, ...answer(item, ability) }));
      const totalScore = dec(answers.filter((a) => a.isCorrect).length);
      await prisma.quizAttempt.create({
        data: {
          quizId: quiz.id,
          studentId: s.id,
          attemptNumber,
          status: AttemptStatus.GRADED,
          startedAt,
          submittedAt,
          gradedAt: submittedAt,
          totalScore,
          attemptQuestions: {
            create: answers.map(({ item, isCorrect, chosen }) => ({
              quizQuestionId: item.id,
              orderIndex: item.orderIndex,
              maxScore: dec(1),
              questionSnapshot: item.snapshot,
              attemptAnswer: {
                create: {
                  isCorrect,
                  awardedScore: dec(isCorrect ? 1 : 0),
                  answeredAt: submittedAt,
                  selectedChoices: { create: chosen.map((choiceId) => ({ choiceId })) },
                },
              },
            })),
          },
        },
      });
      attemptCount++;
      scoresByStudent.set(s.id, [...(scoresByStudent.get(s.id) ?? []), totalScore]);
      return totalScore;
    };

    const firstScores: { student: DemoStudent; score: Prisma.Decimal; startedAt: Date }[] = [];
    for (const s of takers) {
      const startedAt = new Date(openAt.getTime() + random() * windowDays * DAY * 0.9);
      firstScores.push({ student: s, score: await takeAttempt(s, 1, s.ability, startedAt), startedAt });
    }
    // Làm lại: những bạn điểm thấp nhất làm lượt 2 sau khi ôn bài (năng lực nhích lên)
    const retakers = [...firstScores].sort((a, b) => a.score.comparedTo(b.score)).slice(0, quizDef.retakers ?? 0);
    for (const r of retakers) {
      await takeAttempt(r.student, 2, r.student.ability + 0.9, new Date(Math.min(Date.now() - 3_600_000, r.startedAt.getTime() + DAY)));
    }

    // Điểm sổ tự động theo chính sách của đề (như QuizGradeSyncService) + lịch sử điểm
    for (const [studentId, scores] of scoresByStudent) {
      const score =
        method === AttemptGradingMethod.LATEST
          ? scores[scores.length - 1]
          : method === AttemptGradingMethod.AVERAGE
            ? scores.reduce((a, b) => a.plus(b), dec(0)).div(scores.length).toDecimalPlaces(2)
            : scores.reduce((a, b) => (b.greaterThan(a) ? b : a));
      const grade = await prisma.grade.create({
        data: { gradeItemId: gradeItem.id, studentId, score, gradingMethod: GradingMethod.AUTO, gradedBy: null },
      });
      await prisma.gradeHistory.create({
        data: { gradeId: grade.id, gradeItemId: gradeItem.id, studentId, oldScore: null, newScore: score, actorType: ActorType.SYSTEM, reason: 'Chấm tự động đề kiểm tra' },
      });
    }
  }

  // ---------------- Bài tập, bài nộp, chấm điểm ----------------
  const positionByModule = new Map<string, number>();
  let submissionCount = 0;
  for (const a of ASSIGNMENTS) {
    const position = (positionByModule.get(a.module) ?? 0) + 1;
    positionByModule.set(a.module, position);
    const status = a.status ?? ActivityStatus.PUBLISHED;
    const openAt = daysFromNow(a.opensInDays);
    const dueAt = daysFromNow(a.dueInDays);
    const assignment = await prisma.assignment.create({
      data: {
        courseId: course.id,
        moduleId: moduleIds.get(a.module)!,
        createdBy: teacherId,
        title: a.title,
        description: sanitizeRichHtml(a.description),
        maxScore: dec(a.maxScore),
        openAt,
        dueAt,
        status,
        publishedAt: status === ActivityStatus.PUBLISHED ? new Date(Math.min(Date.now(), openAt.getTime())) : null,
        // Bài tập xếp sau các bài học của chủ đề (cùng dãy thứ tự với bài học)
        orderIndex: (lessonCountByModule.get(a.module) ?? 0) + position,
        allowLateSubmission: a.allowLate ?? false,
      },
    });
    const gradeItem = await prisma.gradeItem.create({
      data: { courseId: course.id, category: GradeCategory.ASSIGNMENT, assignmentId: assignment.id, maxScore: dec(a.maxScore) },
    });

    // Học viên chăm nộp trước; những bạn yếu nhất là người nộp trễ hoặc chưa nộp
    const byDiligence = [...students].sort((x, y) => y.ability - x.ability);
    const submitters = byDiligence.slice(0, a.submitted);
    for (const [index, s] of submitters.entries()) {
      const late = index >= a.submitted - (a.late ?? 0);
      const submittedAt = late
        ? new Date(Math.min(Date.now() - 3_600_000, dueAt.getTime() + (0.3 + random()) * DAY))
        : new Date(Math.min(Date.now() - 3_600_000, dueAt.getTime() - (0.2 + random() * 3) * DAY));
      const submission = await prisma.submission.create({
        data: {
          assignmentId: assignment.id,
          studentId: s.id,
          content: sanitizeRichHtml(SUBMISSION_TEXTS[Math.floor(random() * SUBMISSION_TEXTS.length)]),
          isLate: late,
          submittedAt,
        },
      });
      submissionCount++;
      if (index >= a.graded) continue;

      // Điểm theo năng lực, có dao động; nộp trễ bị trừ nhẹ
      const ratio = Math.min(1, Math.max(0.3, 0.72 + s.ability * 0.13 + (random() - 0.5) * 0.16 - (late ? 0.08 : 0)));
      const score = dec(Math.round(ratio * a.maxScore * 4) / 4);
      const feedback = sanitizeRichHtml(feedbackFor(ratio));
      const gradedAt = new Date(Math.min(Date.now() - 1_800_000, submittedAt.getTime() + (1 + random() * 2) * DAY));
      const grade = await prisma.grade.create({
        data: { gradeItemId: gradeItem.id, studentId: s.id, score, feedback, gradingMethod: GradingMethod.MANUAL, gradedBy: teacherId, gradedAt },
      });
      await prisma.gradeHistory.create({
        data: {
          gradeId: grade.id,
          gradeItemId: gradeItem.id,
          studentId: s.id,
          oldScore: null,
          newScore: score,
          newFeedback: feedback,
          actorType: ActorType.USER,
          actorId: teacherId,
          reason: 'Chấm bài nộp',
          changedAt: gradedAt,
        },
      });
      await prisma.submission.update({ where: { id: submission.id }, data: { status: 'GRADED' } });
    }
  }

  // ---------------- Thông báo lớp ----------------
  const announcements = [
    { title: 'Chào mừng các bạn đến với lớp', hoursAgo: 27 * 24, content: '<p>Lớp mình học <b>6 chương</b>, mỗi chương có bài tập và bài kiểm tra ngắn. Các bạn xem mục tiêu học tập ở đầu mỗi chương để biết cần đạt được gì.</p>' },
    { title: 'Đã có điểm Bài tập 1 và Kiểm tra Chương 1', hoursAgo: 17 * 24, content: '<p>Các bạn vào <b>Sổ điểm</b> để xem điểm và nhận xét. Bạn nào dưới 5 điểm bài kiểm tra thì xem lại lời giải thích từng câu nhé.</p>' },
    { title: 'Nhắc hạn Bài tập 3', hoursAgo: 20, content: '<p>Bài tập 3 (Máy tính bỏ túi) còn <b>4 ngày</b> nữa hết hạn. Hiện mới có 7 bạn nộp.</p>' },
    { title: 'Buổi ôn tập trước kiểm tra Chương 4', hoursAgo: 3, content: '<p>Thứ Năm tuần này thầy mở buổi ôn tập trực tuyến lúc 19h. Bạn nào có câu hỏi về DOM và sự kiện thì chuẩn bị trước.</p>' },
  ];
  for (const a of announcements) {
    const createdAt = new Date(Date.now() - a.hoursAgo * 3_600_000);
    await prisma.announcement.create({
      data: { courseId: course.id, authorId: teacherId, title: a.title, content: sanitizeRichHtml(a.content), status: AnnouncementStatus.ACTIVE, createdAt, updatedAt: createdAt },
    });
  }

  // ---------------- Lịch khóa học ----------------
  const quizDom = await prisma.quiz.findFirst({ where: { courseId: course.id, title: { startsWith: 'Kiểm tra Chương 4' } }, select: { id: true } });
  const events: { title: string; inDays: number; hour: number; minutes: number; location?: string; description?: string; linkedQuizId?: bigint }[] = [
    { title: 'Buổi học Chương 4: DOM và sự kiện', inDays: 0, hour: 7, minutes: 180, location: 'Phòng A3-201' },
    { title: 'Buổi ôn tập trực tuyến', inDays: 2, hour: 19, minutes: 90, location: 'Google Meet', description: 'Ôn DOM và sự kiện, giải đáp bài tập 3.' },
    { title: 'Hạn làm Kiểm tra Chương 4', inDays: 6, hour: 22, minutes: 0, linkedQuizId: quizDom?.id },
    { title: 'Buổi học Chương 5: Làm việc với API', inDays: 7, hour: 7, minutes: 180, location: 'Phòng A3-201' },
    { title: 'Báo cáo đồ án cuối kỳ', inDays: 24, hour: 8, minutes: 240, location: 'Phòng A3-201', description: 'Mỗi nhóm trình bày 10 phút.' },
    { title: 'Buổi học Chương 3 (đã diễn ra)', inDays: -14, hour: 7, minutes: 180, location: 'Phòng A3-201' },
  ];
  for (const e of events) {
    const startAt = daysFromNow(e.inDays);
    startAt.setHours(e.hour, 0, 0, 0);
    await prisma.calendarEvent.create({
      data: {
        courseId: course.id,
        createdBy: teacherId,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: e.title,
        description: e.description ?? null,
        location: e.location ?? null,
        startAt,
        endAt: new Date(startAt.getTime() + e.minutes * 60_000),
        sourceType: EventSource.MANUAL,
        ...(e.linkedQuizId ? { linkedQuizId: e.linkedQuizId } : {}),
      },
    });
  }

  // ---------------- Câu hỏi do AI soạn đang chờ duyệt ----------------
  const draftLesson = lessonIds.get(L_DOM2)!;
  const drafts: { content: string; choices: [string, boolean][]; explanation: string; status?: AiDraftStatus; type?: QuestionType }[] = [
    { content: 'Thuộc tính nào của đối tượng sự kiện cho biết phần tử nơi sự kiện phát sinh?', choices: [['event.target', true], ['event.source', false], ['event.parent', false], ['event.origin', false]], explanation: 'Bài học nêu event.target là phần tử nơi sự kiện phát sinh.' },
    { content: 'Vì sao có thể đặt một hàm lắng nghe ở phần tử cha để xử lý cho mọi phần tử con?', choices: [['Vì sự kiện nổi bọt từ phần tử con lên các phần tử cha', true], ['Vì phần tử cha tự sao chép hàm xuống từng con', false], ['Vì trình duyệt chỉ cho phép một hàm lắng nghe', false], ['Vì phần tử con không nhận được sự kiện', false]], explanation: 'Nhờ sự kiện nổi bọt, phần tử cha nhận được sự kiện phát sinh ở các con — đây là kỹ thuật ủy quyền sự kiện.' },
    { content: 'Những phát biểu nào đúng về event.stopPropagation()?', type: QuestionType.MULTIPLE, choices: [['Dừng việc sự kiện nổi bọt lên phần tử cha', true], ['Chỉ nên dùng khi thật cần', true], ['Chặn hành vi mặc định của trình duyệt', false], ['Gỡ mọi hàm lắng nghe của phần tử', false]], explanation: 'stopPropagation dừng nổi bọt và nên hạn chế dùng; chặn hành vi mặc định là việc của preventDefault.' },
    { content: 'Một phần tử có thể đăng ký bao nhiêu hàm lắng nghe cho cùng một sự kiện?', choices: [['Nhiều hàm', true], ['Chỉ một hàm', false], ['Tối đa hai hàm', false], ['Không hàm nào nếu đã có thuộc tính onclick', false]], explanation: 'Bài học nêu một phần tử có thể có nhiều hàm lắng nghe cho cùng một sự kiện.' },
    { content: 'Sự kiện là gì?', choices: [['Một tín hiệu khi người dùng thao tác', true], ['Một thẻ HTML', false], ['Một tệp CSS', false], ['Một kiểu dữ liệu', false]], explanation: 'Câu hỏi quá chung chung nên giáo viên đã bỏ.', status: AiDraftStatus.REJECTED },
  ];
  for (const [index, d] of drafts.entries()) {
    await prisma.aiQuestionDraft.create({
      data: {
        ownerId: teacherId,
        lessonId: draftLesson,
        questionType: d.type ?? QuestionType.SINGLE,
        content: d.content,
        choices: d.choices.map(([content, isCorrect]) => ({ content, isCorrect })),
        explanation: d.explanation,
        status: d.status ?? AiDraftStatus.PENDING,
        reviewedAt: d.status ? daysFromNow(-1) : null,
        createdAt: new Date(Date.now() - (drafts.length - index) * 60_000),
      },
    });
  }

  // ---------------- Thông báo cá nhân (chuông) sinh từ dữ liệu của lớp ----------------
  const notif = await seedNotifications(prisma, [CODE]);

  console.log(`
🎉 Đã tạo lớp demo ${CODE} — "Lập trình Web cơ bản (lớp demo)"

  Mật khẩu chung: ${PASSWORD}
  Giáo viên : ${TEACHER_EMAIL}
  Quản trị  : ${ADMIN_EMAIL}
  Học viên  : demo01@classroomhub.edu.vn … demo20@classroomhub.edu.vn (${students.length} người)

  Nội dung  : ${MODULES.length} chủ đề (đang học Chương 4), ${MODULES.reduce((n, m) => n + m.lessons.length, 0)} bài học, ${MODULES.reduce((n, m) => n + (m.objectives?.length ?? 0), 0)} mục tiêu học tập
  Câu hỏi   : ${questionCount} câu trong bộ "${SET_NAME}" (có giải thích, bài nguồn, mục tiêu), ${skillIds.size} nhãn kỹ năng
  Đề        : ${QUIZZES.length} đề, ${attemptCount} lượt làm · Bài tập: ${ASSIGNMENTS.length} bài, ${submissionCount} bài nộp
  Khác      : ${announcements.length} thông báo lớp, ${events.length} sự kiện lịch, ${notif.notifications} thông báo cá nhân, ${drafts.length - 1} câu hỏi AI chờ duyệt

  Gợi ý thử:
  • Phân tích đề: mở "Kiểm tra Chương 1: HTML" → Phân tích đề (20 lượt đầu, có câu quá khó / phân biệt ngược / dễ).
    "Kiểm tra Chương 3" có 9 lượt (chưa tính độ phân biệt); "Kiểm tra Chương 4" mới 3 lượt (chưa đủ dữ liệu).
  • Sinh câu hỏi bằng AI: Ngân hàng câu hỏi → Sinh bằng AI → chọn một bài dạng trang; mục "Chờ duyệt" đã có sẵn câu.
  • Mục tiêu học tập: bật chỉnh sửa ở trang khóa học → "Chỉnh sửa" mục tiêu của một chương → Gợi ý.
  • Học viên xem lại bài kèm lời giải thích: đăng nhập demo01 → Kiểm tra Chương 1 → xem kết quả.
  • Sổ điểm, tình hình học tập, bài nộp chờ chấm (Bài tập 2 và 3), bài nộp trễ, lịch, thông báo.
`);
}

main()
  .catch((error) => {
    console.error('❌ Lỗi khi tạo dữ liệu demo:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
