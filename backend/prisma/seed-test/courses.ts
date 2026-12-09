/**
 * Danh mục 12 khóa học của bộ dữ liệu kiểm thử — mỗi khóa phủ một nhóm trạng thái / tình huống biên.
 * Xem `scenarios` của từng khóa (cũng được xuất ra file Excel hướng dẫn).
 */
import {
  ActivityStatus,
  AnswerReviewMode,
  AttemptGradingMethod,
  BloomLevel,
  CourseStatus,
  GradeAggregation,
  LessonStatus,
  LessonType,
} from '../../src/generated/prisma/enums.js';
import { hv, range } from './people.js';
import type { CourseSpec, QuestionSpec } from './types.js';

const YT = 'https://www.youtube.com/watch?v=8aGhZQkoFbQ';


// =============================================================================
// 1. WEBT26A — khóa "trình diễn": đủ MỌI trạng thái của bài tập, đề kiểm tra, học liệu, thùng rác
// =============================================================================
const WEB_QUESTIONS: QuestionSpec[] = [
  /* 0 */ { content: 'Thẻ nào chứa nội dung hiển thị chính của một trang HTML?', choices: ['*<body>', '<head>', '<meta>', '<title>'], difficulty: -1.5, explanation: 'Mọi nội dung hiển thị nằm trong body; head chứa thông tin về trang.' },
  /* 1 */ { content: 'Thuộc tính nào bắt buộc để ảnh có văn bản thay thế cho trình đọc màn hình?', choices: ['*alt', 'title', 'src', 'loading'], difficulty: -0.6, explanation: 'alt mô tả ảnh cho người khiếm thị và hiển thị khi ảnh lỗi.' },
  /* 2 */ { content: 'Những thẻ nào là thẻ ngữ nghĩa HTML5? (Chọn tất cả đáp án đúng)', choices: ['*<header>', '*<article>', '*<nav>', '<div>'], difficulty: 0.3, explanation: 'div không mang ý nghĩa; header, article, nav mô tả vai trò của nội dung.' },
  /* 3 */ { content: 'Trong CSS, bộ chọn nào có độ ưu tiên cao nhất?', choices: ['*#menu', '.menu', 'nav', 'nav a'], difficulty: -0.2, explanation: 'Bộ chọn id có độ ưu tiên cao hơn lớp và thẻ.' },
  /* 4 */ { content: 'Thuộc tính Flexbox nào căn các mục theo trục chính?', choices: ['*justify-content', 'align-items', 'flex-wrap', 'order'], difficulty: 0.4 },
  /* 5 */ { content: 'Với box-sizing: border-box, width bao gồm những phần nào?', choices: ['*Nội dung, padding và border', 'Chỉ nội dung', 'Nội dung và margin', 'Tất cả kể cả margin'], difficulty: 0.8 },
  /* 6 */ { content: 'Những đơn vị nào là đơn vị tương đối? (Chọn tất cả đáp án đúng)', choices: ['*rem', '*em', '*%', 'px'], difficulty: 0.5 },
  /* 7 */ { content: 'Từ khóa nào khai báo biến không được gán lại?', choices: ['*const', 'let', 'var', 'static'], difficulty: -1.2 },
  /* 8 */ { content: 'typeof null trả về gì?', choices: ['*"object"', '"null"', '"undefined"', '"number"'], difficulty: 1.2, explanation: 'Lỗi lịch sử của JavaScript được giữ lại để tương thích.' },
  /* 9 */ { content: 'Phương thức nào trả về MẢNG MỚI cùng độ dài, không đổi mảng gốc?', choices: ['*map', 'forEach', 'push', 'splice'], difficulty: 0.1 },
  /* 10 */ { content: 'event.preventDefault() dùng để làm gì?', choices: ['*Chặn hành vi mặc định của trình duyệt', 'Dừng sự kiện nổi bọt', 'Gỡ hàm lắng nghe', 'Tải lại trang'], difficulty: 0.3 },
  /* 11 */ { content: 'Trong React, dữ liệu truyền từ component cha xuống con gọi là gì?', choices: ['*props', 'state', 'context', 'ref'], difficulty: -0.8 },
  /* 12 */ { content: 'Hook nào dùng để lưu trạng thái trong function component?', choices: ['*useState', 'useMemo', 'useRef', 'useId'], difficulty: -0.5 },
  /* 13 */ { content: 'Những phát biểu nào đúng về useEffect? (Chọn tất cả đáp án đúng)', choices: ['*Chạy sau khi render', '*Mảng phụ thuộc rỗng → chạy một lần sau lần render đầu', 'Chạy trước khi render', 'Không thể trả về hàm dọn dẹp'], difficulty: 1.0 },
  /* 14 */ { content: 'Thư mục nào định nghĩa route trong Next.js App Router?', choices: ['*app/', 'pages/', 'routes/', 'public/'], difficulty: 0.2 },
  /* 15 */ { content: 'Mã trạng thái HTTP nào nghĩa là "không tìm thấy"?', choices: ['*404', '401', '500', '302'], difficulty: -1.0 },
  /* 16 */ { content: 'Câu hỏi cũ về thẻ <font> (đã ngừng dùng vì lỗi thời)', choices: ['*Đúng', 'Sai'], retired: true },
];

const WEB_STUDENTS = [...range(1, 30), 'hv.khoa'];

const WEBT26A: CourseSpec = {
  code: 'WEBT26A',
  name: 'Phát triển ứng dụng Web',
  description:
    '<p>Học phần trang bị kiến thức xây dựng ứng dụng web hiện đại: HTML, CSS, JavaScript, React và Next.js. ' +
    'Học viên hoàn thành đồ án nhóm cuối kỳ.</p><ul><li>Số tín chỉ: 3 (2 LT + 1 TH)</li><li>Đánh giá: bài tập 40%, kiểm tra 60%</li></ul>',
  owner: 'gv1',
  status: CourseStatus.ACTIVE,
  schedule: { now: 8, count: 15 },
  students: WEB_STUDENTS,
  removed: [{ student: hv(3), daysAgo: 6 }],
  left: [{ student: hv(4), daysAgo: 3 }],
  gradeConfig: { assignmentWeight: 40, quizWeight: 60, aggregation: GradeAggregation.MEAN_OF_PERCENT },
  questions: WEB_QUESTIONS,
  modules: [
    {
      title: 'Chung',
      lessons: [
        {
          title: 'Đề cương học phần',
          content:
            '<h2>Mục tiêu</h2><p>Sau học phần, học viên xây dựng được ứng dụng web hoàn chỉnh.</p>' +
            '<table><thead><tr><th>Thành phần</th><th>Trọng số</th></tr></thead><tbody><tr><td>Bài tập</td><td>40%</td></tr><tr><td>Kiểm tra</td><td>60%</td></tr></tbody></table>',
        },
        { title: 'Phòng học trực tuyến (Google Meet)', url: 'https://meet.google.com/abc-defg-hij', description: 'Dùng cho các buổi học bù trực tuyến.' },
        { title: 'Quy định lớp học và lịch học', files: [['quy-dinh-lop-hoc.pdf', 320]] },
      ],
      quizzes: [
        {
          title: 'Khảo sát ý kiến giữa kỳ (không tính điểm)',
          instructions: 'Khảo sát ẩn danh về tốc độ giảng dạy. Không tính vào điểm.',
          questions: [11, 12, 15],
          open: -5,
          due: 9,
          scoring: false,
          review: AnswerReviewMode.AFTER_LAST_ATTEMPT,
          participation: 0.55,
        },
      ],
    },
    {
      title: 'Tuần 1–2: HTML & CSS nền tảng',
      week: 1,
      lessons: [
        { title: 'Cấu trúc tài liệu HTML', content: '<p>Một tài liệu HTML gồm <code>&lt;head&gt;</code> và <code>&lt;body&gt;</code>.</p><pre><code>&lt;!DOCTYPE html&gt;\n&lt;html lang="vi"&gt;...&lt;/html&gt;</code></pre>' },
        { title: 'Slide bài giảng HTML5', files: [['slide-html5.pdf', 2450]] },
        { title: 'Mã nguồn ví dụ tuần 1–2', files: [['index.html', 4], ['style.css', 3], ['layout-grid.html', 6], ['flexbox-demo.zip', 1280]] },
        { title: 'MDN – Danh mục thẻ HTML', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element' },
        { title: 'Ghi chú', type: LessonType.LABEL, content: '<p>⚠️ Bài tập 1 và 2 nộp <b>trước 23:59</b> ngày hạn chót.</p>' },
        { title: 'Bài giảng cũ năm 2024 (đã lưu trữ)', content: '<p>Nội dung cũ, giữ lại để tham khảo.</p>', status: LessonStatus.ARCHIVED },
        { title: 'Bài giảng cũ (trong thùng rác, sắp bị xóa vĩnh viễn)', content: '<p>Bản cũ.</p>', deletedDaysAgo: 28 },
      ],
      assignments: [
        {
          title: 'Bài tập 1: Trang giới thiệu bản thân bằng HTML',
          description: '<p>Xây dựng trang giới thiệu bản thân dùng thẻ ngữ nghĩa. Nộp tệp .zip hoặc link GitHub.</p>',
          open: -50,
          due: -43,
          submitRate: 0.97,
          regrades: 2,
        },
        {
          title: 'Bài tập 2: Bố cục responsive với Flexbox / Grid',
          description: '<p>Dựng lại bố cục mẫu, hiển thị tốt trên điện thoại và máy tính.</p>',
          open: -42,
          due: -35,
          allowLate: true,
          cutoff: -28,
          lateRate: 0.2,
          paperGrades: 1,
        },
        { title: 'Bài tập 2 (bản cũ – đã xóa)', open: -42, due: -35, deletedDaysAgo: 2, submitRate: 0 },
      ],
      quizzes: [
        {
          title: 'Kiểm tra 15 phút: HTML',
          questions: [0, 1, 2, 3, 15],
          open: -44,
          due: -40,
          duration: 15,
          review: AnswerReviewMode.AFTER_CLOSE,
          manualGrades: [{ student: hv(2), score: 3, feedback: 'Cộng điểm phúc khảo câu 3.', reason: 'Phúc khảo' }],
        },
        {
          title: 'Luyện tập CSS (làm nhiều lần, tính lần cao nhất)',
          questions: [3, 4, 5, 6],
          open: -30,
          due: 20,
          maxAttempts: 5,
          grading: AttemptGradingMethod.HIGHEST,
          review: AnswerReviewMode.AFTER_LAST_ATTEMPT,
          shuffleQuestions: true,
          shuffleChoices: true,
          retakeRate: 0.6,
          inProgress: [hv(7)],
          skip: [hv(1)],
        },
      ],
    },
    {
      title: 'Tuần 3–4: JavaScript & DOM',
      week: 3,
      lessons: [
        { title: 'Biến, hàm và mảng', content: '<p><code>const</code>, <code>let</code>, hàm mũi tên và các phương thức mảng.</p>' },
        { title: 'Video: Event loop hoạt động thế nào?', url: YT, settings: { display: 'EMBED' } },
        { title: 'Slide JavaScript & DOM', files: [['slide-javascript-dom.pptx', 5320]] },
      ],
      assignments: [
        {
          title: 'Bài tập 3: Todo list bằng JavaScript thuần',
          open: -28,
          due: -21,
          allowLate: true,
          lateRate: 0.15,
          gradedRate: 0.6,
        },
        {
          title: 'Bài tập 4: Xử lý sự kiện DOM (chỉ nộp tệp)',
          description: '<p>Nộp duy nhất một tệp .zip chứa mã nguồn.</p>',
          open: -14,
          due: -2,
          text: false,
          gradedRate: 0,
          submitRate: 0.8,
        },
      ],
      quizzes: [
        {
          title: 'Kiểm tra JavaScript (tính lần gần nhất)',
          questions: [7, 8, 9, 10, 15],
          open: -18,
          due: -10,
          duration: 20,
          maxAttempts: 2,
          grading: AttemptGradingMethod.LATEST,
          review: AnswerReviewMode.AFTER_CLOSE,
          retakeRate: 0.5,
          creditAll: 1,
        },
      ],
    },
    {
      title: 'Tuần 5–7: React cơ bản',
      week: 5,
      lessons: [
        { title: 'Component và props', content: '<p>Component là hàm trả về JSX; props là dữ liệu truyền từ cha xuống con.</p>' },
        { title: 'State và các hook cơ bản', content: '<p><code>useState</code>, <code>useEffect</code>, <code>useMemo</code>.</p>' },
        { title: 'React Server Components (bản nháp – đang soạn)', content: '<p>Đang soạn…</p>', status: LessonStatus.DRAFT },
      ],
      assignments: [
        {
          title: 'Bài tập 5: Component React đầu tiên',
          open: -6,
          due: 3,
          submitRate: 0.5,
          overrides: [
            { student: hv(2), due: 10 },
            { student: hv(5), due: 6, cutoff: 8 },
          ],
          skip: [hv(1)],
        },
        {
          title: 'Bài tập 6: Viết hook useFetch (hạn còn vài giờ)',
          description: '<p>Chỉ nộp phần trả lời dạng văn bản (dán mã nguồn).</p>',
          open: -4,
          due: 0,
          dueHours: 5,
          file: false,
          submitRate: 0.6,
          skip: [hv(1)],
        },
      ],
      quizzes: [
        {
          title: 'Kiểm tra giữa kỳ (trung bình các lượt)',
          instructions: '<p>45 phút, 2 lượt, điểm = <b>trung bình các lượt</b>. Không xem lại đáp án.</p>',
          questions: [0, 2, 4, 7, 9, 11, 12, 13, 14, 15],
          open: -2,
          due: 2,
          duration: 45,
          maxAttempts: 2,
          grading: AttemptGradingMethod.AVERAGE,
          review: AnswerReviewMode.NEVER,
          responseReview: false,
          participation: 0.55,
          retakeRate: 0.3,
          inProgress: [hv(6)],
          expired: [hv(8)],
          skip: [hv(1), hv(2)],
          overrides: [
            { student: hv(2), extraAttempts: 1, extraMinutes: 15 },
            { student: hv(9), due: 5 },
          ],
        },
        {
          title: 'Kiểm tra React (chưa mở)',
          questions: [11, 12, 13],
          open: 3,
          due: 5,
          duration: 30,
        },
      ],
    },
    {
      title: 'Tuần 8–10: Next.js & API',
      week: 8,
      lessons: [
        { title: 'Routing trong Next.js App Router', content: '<p>Mỗi thư mục trong <code>app/</code> là một đoạn đường dẫn.</p>' },
        { title: 'Tài liệu chính thức Next.js', url: 'https://nextjs.org/docs' },
        { title: 'Bộ mã nguồn mẫu Next.js', files: [['nextjs-starter.zip', 48_200], ['huong-dan-cai-dat.pdf', 860]] },
      ],
      assignments: [
        { title: 'Bài tập 7: Trang danh sách sản phẩm với Next.js (chưa mở)', open: 2, due: 12 },
        { title: 'Bài tập 8: Kết nối API & xử lý lỗi (bản nháp)', open: 5, due: 15, status: ActivityStatus.DRAFT },
        {
          title: 'Báo cáo giữa kỳ (đã chấm – CHƯA công bố điểm)',
          description: '<p>Điểm chỉ hiện cho học viên khi giáo viên bấm <b>Công bố điểm</b>.</p>',
          open: -20,
          due: -9,
          manualRelease: 'pending',
        },
        {
          title: 'Bài thu hoạch seminar (đã công bố điểm thủ công)',
          open: -25,
          due: -16,
          manualRelease: 'released',
        },
        {
          title: 'Bài tập bổ sung (giáo viên đã đóng sớm)',
          open: -8,
          due: 4,
          status: ActivityStatus.CLOSED,
          submitRate: 0.4,
          gradedRate: 0,
        },
      ],
      quizzes: [
        { title: 'Kiểm tra Next.js (bản nháp)', questions: [14, 15], open: 10, due: 12, status: ActivityStatus.DRAFT },
        {
          title: 'Kiểm tra bổ sung (giáo viên đã đóng sớm)',
          questions: [9, 10, 11],
          open: -7,
          due: 3,
          status: ActivityStatus.CLOSED,
          closedDaysAgo: 1,
          participation: 0.5,
        },
      ],
    },
    {
      title: 'Tuần 11–13: Đồ án cuối kỳ',
      week: 11,
      lessons: [{ title: 'Yêu cầu đồ án cuối kỳ', content: '<p>Nhóm 3–4 người, xây dựng ứng dụng web hoàn chỉnh có đăng nhập và CRUD.</p>' }],
      assignments: [
        {
          title: 'Đồ án cuối kỳ (thang 100 điểm)',
          maxScore: 100,
          open: -1,
          due: 30,
          allowLate: true,
          cutoff: 37,
          submitRate: 0.1,
        },
      ],
    },
    {
      title: 'Tuần 14–15: Ôn tập (chưa có nội dung)',
      week: 14,
      lessons: [],
    },
    {
      title: 'Chủ đề ẩn: Đề thi các năm trước',
      week: 12,
      hidden: true,
      lessons: [{ title: 'Đề thi cuối kỳ 2025', files: [['de-thi-2025.pdf', 410]] }],
      assignments: [{ title: 'Bài tập ẩn: Thử thách nâng cao', open: -3, due: 7, hidden: true, submitRate: 0 }],
      quizzes: [{ title: 'Đề ôn tập (đang ẩn)', questions: [0, 1, 3, 7], open: -3, due: 20, hidden: true, participation: 0 }],
    },
    {
      title: 'Chủ đề đã xóa: Tài liệu tham khảo cũ',
      week: 2,
      deletedDaysAgo: 5,
      lessons: [{ title: 'Tài liệu jQuery (cũ)', url: 'https://api.jquery.com' }],
      assignments: [{ title: 'Bài tập jQuery (đã xóa cùng chủ đề)', open: -40, due: -33, submitRate: 0 }],
      quizzes: [{ title: 'Kiểm tra jQuery (đã xóa cùng chủ đề)', questions: [9, 10], open: -40, due: -33, participation: 0 }],
    },
  ],
  events: [
    { title: 'Seminar khách mời: Xu hướng Web 2026', day: -6, hour: 14, minutes: 120, location: 'Hội trường A', description: 'Diễn giả từ doanh nghiệp.' },
    { title: 'Buổi học bù: Next.js Server Actions', day: 2, hour: 18, minutes: 120, location: 'Phòng A3-204', link: { type: 'LESSON', title: 'Routing trong Next.js App Router' } },
    { title: 'Thi giữa kỳ trực tuyến', day: 1, hour: 19, minutes: 45, description: 'Làm bài trên hệ thống.', link: { type: 'QUIZ', title: 'Kiểm tra giữa kỳ (trung bình các lượt)' } },
    { title: 'Hạn đăng ký nhóm đồ án', day: 7, hour: 23, link: { type: 'ASSIGNMENT', title: 'Đồ án cuối kỳ (thang 100 điểm)' } },
    { title: 'Buổi học thực hành phòng máy', day: 9, hour: 7, minutes: 180, location: 'Phòng máy B2-105' },
    { title: 'Buổi học bù thứ Bảy (đã hủy)', day: 4, hour: 8, minutes: 120, location: 'Phòng A3-204', cancelled: true },
  ],
  announcements: [
    { title: 'Chào mừng các bạn đến với học phần', content: '<p>Các bạn đọc kỹ <b>Đề cương học phần</b> trong mục Chung nhé.</p>', hoursAgo: 52 * 24 },
    { title: 'Lịch kiểm tra giữa kỳ', content: '<p>Kiểm tra giữa kỳ làm trực tuyến, 45 phút, được làm 2 lượt.</p>', hoursAgo: 5 * 24 },
    {
      title:
        'THÔNG BÁO QUAN TRỌNG: Điều chỉnh lịch học, lịch kiểm tra giữa kỳ và hạn nộp đồ án do trùng lịch Hội thao học viên toàn trường năm học 2026–2027',
      content:
        '<p>Chào các bạn 👋,</p><ul><li>Buổi học thứ Ba chuyển sang <b>học trực tuyến</b>.</li><li>Kiểm tra giữa kỳ giữ nguyên hình thức.</li>' +
        '<li>Hạn nộp đồ án gia hạn thêm <b>5 ngày</b>.</li></ul><p>Tài liệu: https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_tai-lieu-on-tap-giua-ky</p>' +
        '<p>Bạn nào tham gia đội tuyển cần xin phép vắng thì gửi email cho cô kèm giấy xác nhận trước thứ Hai tuần sau để cô sắp xếp bài kiểm tra bù. ' +
        'Mọi thắc mắc về điểm quá trình, các bạn nhắn trực tiếp trên hệ thống hoặc gặp cô vào giờ tiếp học viên chiều thứ Tư.</p>',
      hoursAgo: 0.5,
    },
    { title: 'Nghỉ học ngày 20/11 (đã hủy thông báo)', content: '<p>Thông báo này đã được giáo viên hủy.</p>', hoursAgo: 30, cancelled: true },
  ],
  scenarios: [
    'Khóa TRÌNH DIỄN: đủ mọi trạng thái bài tập (đã chấm, chờ chấm, quá hạn, cho nộp trễ + hạn cuối, sắp hạn trong vài giờ, chưa mở, nháp, đóng sớm, ẩn, công bố điểm thủ công chưa / đã công bố, thang 100 điểm, chỉ văn bản, chỉ tệp).',
    'Đề kiểm tra: HIGHEST / LATEST / AVERAGE, xem đáp án NEVER / AFTER_LAST_ATTEMPT / AFTER_CLOSE, đảo câu / đảo đáp án, không tính điểm, chưa mở, nháp, đóng sớm, ẩn, chấm lại "cho điểm tất cả", giáo viên sửa tay điểm.',
    'Hạn riêng & thêm lượt: hv002 (gia hạn bài tập 5 + thêm 1 lượt, thêm 15 phút đề giữa kỳ), hv005 (gia hạn bài tập 5), hv009 (dời hạn đề giữa kỳ).',
    'Lượt làm dở: hv006 (giữa kỳ, còn hạn), hv007 (luyện tập CSS), hv008 (giữa kỳ, đã hết giờ → hệ thống tự chốt).',
    'Ghi danh: hv003 bị gỡ (không tự vào lại được), hv004 tự rời (vào lại bằng mã được), hv.khoa bị khóa tài khoản vẫn trong lớp.',
    'Thùng rác: 1 chủ đề đã xóa (kèm học liệu, bài tập, đề), 1 bài tập xóa lẻ, 1 học liệu xóa 28 ngày trước (sắp bị dọn sau 30 ngày).',
    'Học liệu: trang (bảng, code), tệp, thư mục nhiều tệp (có tệp 48 MB), liên kết, video YouTube nhúng, nhãn, bản nháp, đã lưu trữ; chủ đề ẩn; chủ đề rỗng.',
    'Lịch: sự kiện đã qua / sắp tới, gắn hoạt động liên quan, sự kiện đã hủy (thông báo "Sự kiện đã hủy"). Thông báo lớp rất dài + thông báo đã hủy.',
  ],
};

// =============================================================================
// 2. CSDLT26B — cơ sở dữ liệu: cách tính điểm TOTAL_POINTS + điểm thiếu tính 0
// =============================================================================
const CSDLT26B: CourseSpec = {
  code: 'CSDLT26B',
  name: 'Cơ sở dữ liệu',
  description: '<p>Mô hình quan hệ, SQL, chuẩn hóa và giao dịch.</p>',
  owner: 'gv1',
  status: CourseStatus.ACTIVE,
  schedule: { now: 6, count: 15 },
  students: [hv(1), ...range(16, 44), 'hv.doimk'],
  gradeConfig: { assignmentWeight: 30, quizWeight: 70, missingAsZero: true, aggregation: GradeAggregation.TOTAL_POINTS },
  questions: [
    { content: 'Khóa chính (primary key) có tính chất nào?', choices: ['*Duy nhất và không NULL', 'Có thể trùng lặp', 'Luôn là số nguyên', 'Bắt buộc tự tăng'], difficulty: -0.8 },
    { content: 'Câu lệnh SQL nào lấy dữ liệu từ bảng?', choices: ['*SELECT', 'INSERT', 'UPDATE', 'GRANT'], difficulty: -1.5 },
    { content: 'Mệnh đề nào lọc nhóm sau GROUP BY?', choices: ['*HAVING', 'WHERE', 'ORDER BY', 'LIMIT'], difficulty: 0.4 },
    { content: 'Loại JOIN nào giữ mọi dòng của bảng bên trái?', choices: ['*LEFT JOIN', 'INNER JOIN', 'CROSS JOIN', 'RIGHT JOIN'], difficulty: 0 },
    { content: 'Dạng chuẩn 3NF loại bỏ loại phụ thuộc nào?', choices: ['*Phụ thuộc bắc cầu', 'Phụ thuộc đa trị', 'Phụ thuộc hàm đầy đủ', 'Phụ thuộc kết nối'], difficulty: 1.1 },
    { content: 'Những tính chất nào thuộc ACID? (Chọn tất cả)', choices: ['*Atomicity', '*Isolation', '*Durability', 'Availability'], difficulty: 0.6 },
    { content: 'Chỉ mục (index) giúp gì?', choices: ['*Tăng tốc truy vấn tìm kiếm', 'Giảm dung lượng bảng', 'Mã hóa dữ liệu', 'Sao lưu dữ liệu'], difficulty: -0.4 },
    { content: 'Khóa ngoại dùng để làm gì?', choices: ['*Đảm bảo toàn vẹn tham chiếu giữa hai bảng', 'Tăng tốc truy vấn', 'Mã hóa cột', 'Tạo khóa chính'], difficulty: -0.2 },
    { content: 'COUNT(*) khác COUNT(cot) ở điểm nào?', choices: ['*COUNT(cot) bỏ qua giá trị NULL', 'Không khác gì', 'COUNT(*) bỏ qua NULL', 'COUNT(cot) đếm cả dòng trùng'], difficulty: 0.9 },
    { content: 'Mức cô lập nào chặn được đọc bẩn (dirty read)?', choices: ['*READ COMMITTED', 'READ UNCOMMITTED', 'Không mức nào', 'Chỉ SERIALIZABLE mới chặn được'], difficulty: 1.4 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Đề cương môn Cơ sở dữ liệu', content: '<p>Đánh giá: bài tập 30%, kiểm tra 70%. Bài không nộp tính 0 điểm.</p>' }] },
    {
      title: 'Chương 1: Mô hình quan hệ',
      week: 1,
      lessons: [
        { title: 'Khái niệm quan hệ, thuộc tính, khóa', content: '<p>Quan hệ là bảng gồm các bộ (dòng) và thuộc tính (cột).</p>' },
        { title: 'Slide chương 1', files: [['csdl-chuong1.pdf', 1800]] },
      ],
      assignments: [{ title: 'Bài tập 1: Thiết kế lược đồ quan hệ', open: -38, due: -30, submitRate: 0.9 }],
      quizzes: [{ title: 'Kiểm tra chương 1', questions: [0, 6, 7], open: -32, due: -28, duration: 10 }],
    },
    {
      title: 'Chương 2: Ngôn ngữ SQL',
      week: 3,
      lessons: [
        { title: 'SELECT, WHERE, ORDER BY', content: '<pre><code>SELECT ho_ten FROM hoc_vien WHERE diem &gt;= 8 ORDER BY diem DESC;</code></pre>' },
        { title: 'JOIN và GROUP BY', content: '<p>Kết hợp bảng và thống kê theo nhóm.</p>' },
        { title: 'Bộ dữ liệu thực hành', files: [['qlsv.sql', 96], ['qlbh.sql', 210]] },
        { title: 'SQLBolt – luyện SQL trực tuyến', url: 'https://sqlbolt.com' },
      ],
      assignments: [
        { title: 'Bài tập 2: 20 câu truy vấn SQL', open: -18, due: -4, allowLate: true, lateRate: 0.25, gradedRate: 0.5 },
        { title: 'Bài tập 3: Truy vấn lồng nhau', open: -2, due: 5, submitRate: 0.45 },
      ],
      quizzes: [
        { title: 'Kiểm tra SQL (làm 3 lần, lấy cao nhất)', questions: [1, 2, 3, 8], open: -10, due: 4, maxAttempts: 3, retakeRate: 0.5, review: AnswerReviewMode.AFTER_LAST_ATTEMPT },
      ],
    },
    {
      title: 'Chương 3: Chuẩn hóa & giao dịch',
      week: 7,
      lessons: [{ title: 'Phụ thuộc hàm và dạng chuẩn', content: '<p>1NF, 2NF, 3NF, BCNF.</p>' }],
      assignments: [{ title: 'Bài tập 4: Chuẩn hóa lược đồ (chưa mở)', open: 4, due: 14 }],
      quizzes: [{ title: 'Kiểm tra chuẩn hóa & giao dịch (chưa mở)', questions: [4, 5, 9], open: 8, due: 10, duration: 20 }],
    },
  ],
  events: [{ title: 'Giờ giải đáp thắc mắc SQL', day: 3, hour: 15, minutes: 60, location: 'Phòng giảng viên C1-02' }],
  announcements: [{ title: 'Bài không nộp tính 0 điểm', content: '<p>Lưu ý: khóa này tính điểm thiếu là 0 trong sổ điểm.</p>', hoursAgo: 10 * 24 }],
  scenarios: [
    'Sổ điểm: cách tổng hợp TOTAL_POINTS, bài thiếu tính 0 (missingAsZero), trọng số 30/70.',
    'hv.doimk (bắt buộc đổi mật khẩu) đã ghi danh khóa này.',
    'Đề làm 3 lượt lấy điểm cao nhất, xem đáp án sau lượt cuối.',
  ],
};

// =============================================================================
// 3. TTNT26C — Trí tuệ nhân tạo: tính năng AI (mục tiêu Bloom, nhãn kỹ năng, câu hỏi AI chờ duyệt)
// =============================================================================
const TTNT26C: CourseSpec = {
  code: 'TTNT26C',
  name: 'Nhập môn Trí tuệ nhân tạo',
  description: '<p>Tìm kiếm, học máy cơ bản và mạng nơ-ron. Khóa học có <b>mục tiêu học tập</b> và ngân hàng câu hỏi gắn kỹ năng.</p>',
  owner: 'gv1',
  status: CourseStatus.ACTIVE,
  joinEnabled: false,
  schedule: { now: 4, count: 12 },
  students: [hv(1), ...range(31, 59)],
  gradeConfig: { assignmentWeight: 50, quizWeight: 50 },
  questions: [
    { content: 'Thuật toán tìm kiếm nào đảm bảo tìm được đường đi ngắn nhất khi mọi cạnh có cùng chi phí?', choices: ['*BFS', 'DFS', 'Leo đồi', 'Tìm kiếm ngẫu nhiên'], difficulty: -0.3, lesson: 'Tìm kiếm mù: BFS và DFS', objective: [1, 0], skill: 'Tìm kiếm', explanation: 'BFS duyệt theo từng mức nên gặp đích ở độ sâu nhỏ nhất trước.' },
    { content: 'Hàm heuristic chấp nhận được (admissible) có tính chất nào?', choices: ['*Không bao giờ ước lượng vượt chi phí thật', 'Luôn bằng 0', 'Luôn lớn hơn chi phí thật', 'Chỉ dùng cho DFS'], difficulty: 0.8, lesson: 'Tìm kiếm có thông tin: A*', objective: [1, 1], skill: 'Tìm kiếm', explanation: 'Heuristic không ước lượng quá giúp A* tìm được lời giải tối ưu.' },
    { content: 'DFS dùng cấu trúc dữ liệu nào để lưu các nút chờ duyệt?', choices: ['*Ngăn xếp (stack)', 'Hàng đợi (queue)', 'Hàng đợi ưu tiên', 'Bảng băm'], difficulty: -0.6, lesson: 'Tìm kiếm mù: BFS và DFS', objective: [1, 0], skill: 'Tìm kiếm', explanation: 'DFS đi sâu nhất trước nên dùng ngăn xếp (hoặc đệ quy).' },
    { content: 'Học có giám sát cần loại dữ liệu nào?', choices: ['*Dữ liệu có nhãn', 'Dữ liệu không nhãn', 'Chỉ dữ liệu ảnh', 'Không cần dữ liệu'], difficulty: -1.0, lesson: 'Học máy là gì?', objective: [2, 0], skill: 'Học máy', explanation: 'Mô hình học từ cặp (đầu vào, nhãn đúng).' },
    { content: 'Hiện tượng mô hình học thuộc dữ liệu huấn luyện, dự đoán kém trên dữ liệu mới gọi là gì?', choices: ['*Quá khớp (overfitting)', 'Chưa khớp (underfitting)', 'Chuẩn hóa', 'Hội tụ'], difficulty: 0.2, lesson: 'Đánh giá mô hình', objective: [2, 1], skill: 'Học máy', explanation: 'Overfitting: sai số huấn luyện thấp nhưng sai số kiểm tra cao.' },
    { content: 'Những kỹ thuật nào giúp giảm quá khớp? (Chọn tất cả)', choices: ['*Thêm dữ liệu huấn luyện', '*Regularization', '*Dropout', 'Tăng số tham số mô hình'], difficulty: 0.9, lesson: 'Đánh giá mô hình', objective: [2, 1], skill: 'Học máy', explanation: 'Tăng tham số thường làm quá khớp nặng hơn.' },
    { content: 'Độ đo nào phù hợp khi dữ liệu mất cân bằng lớp?', choices: ['*F1-score', 'Accuracy', 'Số dòng dữ liệu', 'Thời gian huấn luyện'], difficulty: 1.2, lesson: 'Đánh giá mô hình', objective: [2, 2], skill: 'Đánh giá mô hình', explanation: 'Accuracy dễ đánh lừa khi một lớp chiếm đa số.' },
    { content: 'Hàm kích hoạt ReLU trả về gì với đầu vào âm?', choices: ['*0', 'Chính đầu vào', '1', '-1'], difficulty: -0.2, lesson: 'Nơ-ron nhân tạo', objective: [3, 0], skill: 'Mạng nơ-ron', explanation: 'ReLU(x) = max(0, x).' },
    { content: 'Thuật toán dùng để cập nhật trọng số mạng nơ-ron là gì?', choices: ['*Lan truyền ngược kết hợp gradient descent', 'BFS', 'K-means', 'Quy hoạch động'], difficulty: 0.5, lesson: 'Nơ-ron nhân tạo', objective: [3, 1], skill: 'Mạng nơ-ron', explanation: 'Lan truyền ngược tính gradient, gradient descent cập nhật trọng số.' },
    { content: 'Tỉ lệ học (learning rate) quá lớn gây ra điều gì?', choices: ['*Mất ổn định, không hội tụ', 'Huấn luyện quá chậm', 'Không ảnh hưởng gì', 'Tăng dữ liệu'], difficulty: 0.4, lesson: 'Nơ-ron nhân tạo', objective: [3, 1], skill: 'Mạng nơ-ron', explanation: 'Bước nhảy quá lớn làm hàm mất mát dao động hoặc tăng vọt.' },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Giới thiệu học phần AI', content: '<p>Học phần sử dụng Python và Jupyter Notebook.</p>' }] },
    {
      title: 'Chủ đề 1: Bài toán tìm kiếm',
      week: 1,
      objectives: [
        ['Trình bày được nguyên lý BFS và DFS', BloomLevel.UNDERSTAND],
        ['Áp dụng A* với heuristic chấp nhận được', BloomLevel.APPLY],
        ['So sánh độ phức tạp các chiến lược tìm kiếm', BloomLevel.ANALYZE],
      ],
      lessons: [
        { title: 'Tìm kiếm mù: BFS và DFS', content: '<p>BFS duyệt theo chiều rộng dùng hàng đợi; DFS duyệt theo chiều sâu dùng ngăn xếp. BFS tối ưu khi chi phí cạnh bằng nhau.</p>' },
        { title: 'Tìm kiếm có thông tin: A*', content: '<p>A* chọn nút có f(n) = g(n) + h(n) nhỏ nhất. Nếu h chấp nhận được, A* tối ưu.</p>' },
        { title: 'Notebook thực hành tìm kiếm', files: [['search-lab.ipynb', 240]] },
      ],
      assignments: [{ title: 'Bài tập 1: Cài đặt BFS/DFS giải mê cung', open: -20, due: -12, gradedRate: 1 }],
      quizzes: [{ title: 'Kiểm tra chủ đề 1: Tìm kiếm', questions: [0, 1, 2], open: -14, due: -9, duration: 15, review: AnswerReviewMode.AFTER_CLOSE }],
    },
    {
      title: 'Chủ đề 2: Học máy cơ bản',
      week: 3,
      objectives: [
        ['Phân biệt học có giám sát và không giám sát', BloomLevel.UNDERSTAND],
        ['Nhận diện quá khớp và đề xuất cách khắc phục', BloomLevel.ANALYZE],
        ['Đánh giá mô hình bằng độ đo phù hợp', BloomLevel.EVALUATE],
      ],
      lessons: [
        { title: 'Học máy là gì?', content: '<p>Học có giám sát dùng dữ liệu có nhãn; học không giám sát tìm cấu trúc trong dữ liệu không nhãn.</p>' },
        { title: 'Đánh giá mô hình', content: '<p>Chia tập train/test, theo dõi overfitting; dùng precision, recall, F1 khi dữ liệu mất cân bằng.</p>' },
      ],
      assignments: [{ title: 'Bài tập 2: Phân loại hoa Iris', open: -5, due: 4, submitRate: 0.5 }],
      quizzes: [{ title: 'Kiểm tra chủ đề 2: Học máy', questions: [3, 4, 5, 6], open: -4, due: 6, maxAttempts: 2, retakeRate: 0.4, review: AnswerReviewMode.AFTER_LAST_ATTEMPT }],
    },
    {
      title: 'Chủ đề 3: Mạng nơ-ron',
      week: 6,
      objectives: [
        ['Giải thích hoạt động của một nơ-ron nhân tạo', BloomLevel.UNDERSTAND],
        ['Xây dựng mạng nơ-ron đơn giản bằng thư viện', BloomLevel.CREATE],
      ],
      lessons: [{ title: 'Nơ-ron nhân tạo', content: '<p>Nơ-ron tính tổng có trọng số rồi qua hàm kích hoạt (ReLU, sigmoid). Trọng số cập nhật bằng lan truyền ngược.</p>' }],
      quizzes: [{ title: 'Kiểm tra chủ đề 3 (bản nháp)', questions: [7, 8, 9], open: 14, due: 16, status: ActivityStatus.DRAFT }],
    },
  ],
  aiDrafts: [
    { lesson: 'Đánh giá mô hình', content: 'Khi nào nên ưu tiên recall hơn precision?', choices: ['*Khi bỏ sót mẫu dương gây hậu quả nghiêm trọng (vd. chẩn đoán bệnh)', 'Khi dữ liệu cân bằng', 'Khi muốn giảm thời gian huấn luyện', 'Không bao giờ'], explanation: 'Recall cao giúp hạn chế bỏ sót ca dương tính.' },
    { lesson: 'Đánh giá mô hình', content: 'Tập kiểm tra (test set) dùng để làm gì?', choices: ['*Ước lượng hiệu năng trên dữ liệu chưa thấy', 'Huấn luyện mô hình', 'Chọn tham số học', 'Tăng dữ liệu'], explanation: 'Test set phải tách biệt hoàn toàn với quá trình huấn luyện.' },
    { lesson: 'Học máy là gì?', content: 'Phân cụm K-means thuộc loại học nào?', choices: ['*Học không giám sát', 'Học có giám sát', 'Học tăng cường', 'Không phải học máy'], explanation: 'K-means nhóm dữ liệu không nhãn.', status: 'ACCEPTED', edited: true },
    { lesson: 'Học máy là gì?', content: 'Học máy là gì?', choices: ['*Máy học', 'Máy tính', 'Máy in', 'Máy bay'], explanation: 'Câu hỏi quá sơ sài nên giáo viên từ chối.', status: 'REJECTED' },
  ],
  announcements: [{ title: 'Đã tắt tham gia bằng mã', content: '<p>Lớp đã đủ sĩ số; học viên mới liên hệ giáo viên để được thêm vào.</p>', hoursAgo: 20 * 24 }],
  scenarios: [
    'Tham gia bằng mã ĐÃ TẮT: hv.moi nhập TTNT26C sẽ bị từ chối.',
    'AI: mục tiêu học tập (Bloom) theo chủ đề, nhãn kỹ năng trong đề, câu hỏi có giải thích + bài nguồn + mục tiêu → xem "Phân tích học tập" / "Phân tích đề".',
    'Câu hỏi AI soạn: 2 chờ duyệt, 1 đã chấp nhận (đã sửa), 1 đã từ chối (gv1 → Ngân hàng câu hỏi / Câu hỏi AI).',
    'Nhật ký gọi AI (thành công / lỗi / bị từ chối / gián đoạn) để admin xem thống kê AI.',
  ],
};

// =============================================================================
// 4. LTDD26D — của gv2 (phân quyền chéo: gv1 không vào được)
// =============================================================================
const LTDD26D: CourseSpec = {
  code: 'LTDD26D',
  name: 'Lập trình ứng dụng di động',
  description: '<p>Phát triển ứng dụng di động đa nền tảng với React Native.</p>',
  owner: 'gv2',
  status: CourseStatus.ACTIVE,
  schedule: { now: 9, count: 15 },
  students: [...range(1, 10), ...range(61, 80)],
  questions: [
    { content: 'React Native dịch giao diện sang gì?', choices: ['*Thành phần giao diện gốc của hệ điều hành', 'Trang HTML trong WebView', 'Ảnh tĩnh', 'Mã máy'], difficulty: 0.2 },
    { content: 'Thành phần nào hiển thị danh sách dài hiệu quả?', choices: ['*FlatList', 'ScrollView', 'View', 'Text'], difficulty: 0.4 },
    { content: 'AsyncStorage dùng để làm gì?', choices: ['*Lưu dữ liệu khóa–giá trị trên thiết bị', 'Gọi API', 'Vẽ đồ họa', 'Điều hướng màn hình'], difficulty: -0.3 },
    { content: 'Expo là gì?', choices: ['*Bộ công cụ giúp phát triển React Native nhanh hơn', 'Một hệ điều hành', 'Một ngôn ngữ lập trình', 'Một CSDL'], difficulty: -0.8 },
    { content: 'Những cách điều hướng phổ biến trong React Navigation? (Chọn tất cả)', choices: ['*Stack', '*Tab', '*Drawer', 'Grid'], difficulty: 0.7 },
    { content: 'Hook nào lắng nghe trạng thái ứng dụng (nền / hoạt động)?', choices: ['*AppState', 'useLayoutEffect', 'useRef', 'useId'], difficulty: 1.1 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Cài đặt môi trường Expo', content: '<p>Cài Node.js, Expo CLI và ứng dụng Expo Go.</p>' }] },
    {
      title: 'Phần 1: Giao diện',
      week: 1,
      lessons: [
        { title: 'View, Text, StyleSheet', content: '<p>Các thành phần giao diện cơ bản.</p>' },
        { title: 'Danh sách với FlatList', content: '<p>Hiển thị danh sách lớn hiệu quả.</p>' },
      ],
      assignments: [{ title: 'Bài tập 1: Màn hình đăng nhập', open: -50, due: -42 }, { title: 'Bài tập 2: Danh sách sản phẩm', open: -30, due: -20, allowLate: true, lateRate: 0.2 }],
      quizzes: [{ title: 'Kiểm tra giao diện', questions: [0, 1, 3], open: -35, due: -30, duration: 15 }],
    },
    {
      title: 'Phần 2: Dữ liệu & điều hướng',
      week: 6,
      lessons: [{ title: 'React Navigation', content: '<p>Stack, Tab, Drawer navigator.</p>' }, { title: 'Lưu trữ cục bộ', content: '<p>AsyncStorage, SecureStore.</p>' }],
      assignments: [{ title: 'Bài tập 3: Ứng dụng ghi chú', open: -3, due: 6, submitRate: 0.4 }],
      quizzes: [{ title: 'Kiểm tra điều hướng & lưu trữ', questions: [2, 4, 5], open: -1, due: 3, maxAttempts: 2, grading: AttemptGradingMethod.LATEST, participation: 0.5 }],
    },
  ],
  announcements: [{ title: 'Mang điện thoại Android/iOS đến lớp', content: '<p>Buổi tới thực hành trên thiết bị thật.</p>', hoursAgo: 40 }],
  scenarios: ['Khóa của gv2: đăng nhập gv1 KHÔNG xem / sửa được (test phân quyền chéo giữa giáo viên).', 'hv001–hv010 học chung khóa này với WEBT26A → test lịch & thông báo gộp nhiều khóa.'],
};

// =============================================================================
// 5. MMTT25E — ĐÃ KẾT THÚC (CLOSED): chỉ xem, không thêm nội dung / nộp bài mới
// =============================================================================
const MMTT25E: CourseSpec = {
  code: 'MMTT25E',
  name: 'Mạng máy tính',
  description: '<p>Mô hình OSI, TCP/IP, định tuyến và bảo mật mạng.</p>',
  owner: 'gv1',
  status: CourseStatus.CLOSED,
  schedule: { now: 18, count: 15 },
  students: [hv(1), hv(2), ...range(81, 108)],
  gradeConfig: { assignmentWeight: 40, quizWeight: 60 },
  questions: [
    { content: 'Mô hình OSI có bao nhiêu tầng?', choices: ['*7', '4', '5', '6'], difficulty: -1.4 },
    { content: 'Giao thức nào thuộc tầng giao vận?', choices: ['*TCP', 'IP', 'HTTP', 'Ethernet'], difficulty: -0.3 },
    { content: 'Địa chỉ 192.168.1.10/24 thuộc mạng nào?', choices: ['*192.168.1.0', '192.168.0.0', '192.168.1.255', '10.0.0.0'], difficulty: 0.6 },
    { content: 'DNS dùng để làm gì?', choices: ['*Phân giải tên miền thành địa chỉ IP', 'Cấp phát địa chỉ IP', 'Mã hóa dữ liệu', 'Định tuyến gói tin'], difficulty: -0.6 },
    { content: 'Bắt tay ba bước của TCP gồm?', choices: ['*SYN, SYN-ACK, ACK', 'SYN, ACK, FIN', 'GET, POST, PUT', 'HELLO, ACK, BYE'], difficulty: 0.5 },
    { content: 'Những giao thức nào dùng UDP? (Chọn tất cả)', choices: ['*DNS', '*DHCP', 'HTTP/1.1', 'SMTP'], difficulty: 1.2 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Đề cương Mạng máy tính', content: '<p>Học kỳ đã kết thúc. Xem lại điểm trong tab Điểm số.</p>' }] },
    {
      title: 'Phần 1: Mô hình OSI & TCP/IP',
      week: 1,
      lessons: [{ title: 'Mô hình 7 tầng OSI', content: '<p>Vật lý, liên kết dữ liệu, mạng, giao vận, phiên, trình diễn, ứng dụng.</p>' }, { title: 'Slide TCP/IP', files: [['tcp-ip.pdf', 3100]] }],
      assignments: [{ title: 'Bài tập 1: Phân tích gói tin Wireshark', open: -110, due: -100, regrades: 1 }],
      quizzes: [{ title: 'Kiểm tra OSI', questions: [0, 1, 3], open: -100, due: -95, duration: 15, review: AnswerReviewMode.AFTER_CLOSE }],
    },
    {
      title: 'Phần 2: Định tuyến & dịch vụ mạng',
      week: 8,
      lessons: [{ title: 'Chia mạng con (subnetting)', content: '<p>CIDR và mặt nạ mạng.</p>' }],
      assignments: [{ title: 'Bài tập 2: Chia mạng con cho doanh nghiệp', open: -60, due: -50, allowLate: true, lateRate: 0.15 }],
      quizzes: [{ title: 'Kiểm tra cuối kỳ', questions: [0, 1, 2, 3, 4, 5], open: -20, due: -16, duration: 60, review: AnswerReviewMode.AFTER_CLOSE }],
    },
  ],
  announcements: [{ title: 'Khóa học đã kết thúc', content: '<p>Cảm ơn các bạn. Điểm tổng kết đã có trong sổ điểm.</p>', hoursAgo: 13 * 24 }],
  scenarios: [
    'Khóa ĐÃ KẾT THÚC (CLOSED): giáo viên không thêm nội dung mới được; học viên không nộp bài / làm đề được nữa, vẫn xem lại bài và điểm.',
    'Toàn bộ bài đã chấm, đề đã đóng → học viên xem lại đáp án (AFTER_CLOSE). hv.moi nhập mã MMTT25E sẽ bị từ chối (khóa đã kết thúc).',
  ],
};

// =============================================================================
// 6. KTPMT24F — ĐÃ LƯU TRỮ (ARCHIVED): chỉ đọc hoàn toàn, ẩn khỏi lịch
// =============================================================================
const KTPMT24F: CourseSpec = {
  code: 'KTPMT24F',
  name: 'Kiểm thử phần mềm (học kỳ 2 – 2024)',
  description: '<p>Kỹ thuật kiểm thử hộp đen, hộp trắng và kiểm thử tự động.</p>',
  owner: 'gv2',
  status: CourseStatus.ARCHIVED,
  schedule: { now: 75, count: 15 },
  students: [hv(1), ...range(111, 139)],
  questions: [
    { content: 'Kiểm thử hộp đen dựa vào đâu?', choices: ['*Đặc tả yêu cầu', 'Mã nguồn', 'Cơ sở dữ liệu', 'Kiến trúc máy chủ'], difficulty: -0.5 },
    { content: 'Phân vùng tương đương nhằm mục đích gì?', choices: ['*Giảm số ca kiểm thử mà vẫn bao phủ tốt', 'Tăng số ca kiểm thử', 'Kiểm tra hiệu năng', 'Tìm lỗi bảo mật'], difficulty: 0.3 },
    { content: 'Độ bao phủ nhánh (branch coverage) thuộc loại kiểm thử nào?', choices: ['*Hộp trắng', 'Hộp đen', 'Chấp nhận', 'Hồi quy'], difficulty: 0.1 },
    { content: 'Kiểm thử hồi quy dùng khi nào?', choices: ['*Sau khi sửa đổi mã nguồn', 'Trước khi viết mã', 'Chỉ khi triển khai', 'Không bao giờ'], difficulty: -0.2 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Giới thiệu môn học', content: '<p>Khóa học đã lưu trữ.</p>' }] },
    {
      title: 'Chương 1: Kỹ thuật kiểm thử',
      week: 1,
      lessons: [{ title: 'Hộp đen và hộp trắng', content: '<p>So sánh hai cách tiếp cận.</p>' }],
      assignments: [{ title: 'Bài tập: Viết ca kiểm thử cho form đăng ký', open: -520, due: -510 }],
      quizzes: [{ title: 'Kiểm tra cuối kỳ', questions: [0, 1, 2, 3], open: -440, due: -435, duration: 30, review: AnswerReviewMode.AFTER_CLOSE }],
    },
  ],
  scenarios: ['Khóa ĐÃ LƯU TRỮ (ARCHIVED): chỉ đọc hoàn toàn, không sửa được gì (kể cả thông báo lớp), không hiện trên lịch.', 'Admin / gv2 chuyển lại ACTIVE để test khôi phục từ lưu trữ.'],
};

// =============================================================================
// 7. UXT26G — sắp khai giảng: mọi thứ chưa mở / bản nháp
// =============================================================================
const UXT26G: CourseSpec = {
  code: 'UXT26G',
  name: 'Thiết kế trải nghiệm người dùng (UX/UI)',
  description: '<p>Nghiên cứu người dùng, wireframe, prototype với Figma. <i>Khai giảng sau 2 tuần.</i></p>',
  owner: 'gv3',
  status: CourseStatus.ACTIVE,
  schedule: { now: -1, count: 10 },
  students: range(1, 12),
  questions: [
    { content: 'Wireframe là gì?', choices: ['*Bản phác thảo bố cục mức thấp', 'Bản thiết kế hoàn chỉnh có màu sắc', 'Mã nguồn giao diện', 'Tài liệu kiểm thử'], difficulty: -0.5 },
    { content: 'Persona dùng để làm gì?', choices: ['*Đại diện cho nhóm người dùng mục tiêu', 'Đặt tên dự án', 'Chọn màu chủ đạo', 'Viết mã'], difficulty: 0 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Chào mừng – đọc trước khi khai giảng', content: '<p>Cài đặt Figma và tạo tài khoản trước buổi đầu.</p>' }] },
    {
      title: 'Tuần 1: Nghiên cứu người dùng',
      week: 1,
      lessons: [
        { title: 'Phỏng vấn người dùng (bản nháp)', content: '<p>Đang soạn.</p>', status: LessonStatus.DRAFT },
        { title: 'Mẫu persona (bản nháp)', files: [['persona-template.fig', 1500]], status: LessonStatus.DRAFT },
      ],
      assignments: [{ title: 'Bài tập 1: Xây dựng persona (chưa mở)', open: 16, due: 23 }],
      quizzes: [{ title: 'Kiểm tra đầu vào (bản nháp)', questions: [0, 1], open: 14, due: 15, status: ActivityStatus.DRAFT }],
    },
  ],
  scenarios: ['Khóa SẮP KHAI GIẢNG: lịch học bắt đầu sau 1–2 tuần, học liệu nháp, bài tập chưa mở, đề nháp → học viên chỉ thấy lời chào.', '12 học viên đã vào sớm (hv001–hv012).'],
};

// =============================================================================
// 8. EMPTY26H — khóa vừa tạo: không nội dung, không học viên, chưa đặt lịch
// =============================================================================
const EMPTY26H: CourseSpec = {
  code: 'EMPTY26H',
  name: 'Khóa học mới tạo (chưa có nội dung)',
  description: '',
  owner: 'gv1',
  status: CourseStatus.ACTIVE,
  schedule: null,
  students: [],
  modules: [{ title: 'Chung', lessons: [] }],
  scenarios: ['Khóa RỖNG: không nội dung, không học viên, chưa có lịch → kiểm tra mọi trạng thái trống (empty state), sổ điểm trống, phân tích trống.', 'Dùng thử "Kế hoạch giảng dạy" (AI) để sinh chủ đề cho khóa này.'],
};

// =============================================================================
// 9. DSAT26J — cấu trúc dữ liệu: thùng rác dày đặc, câu hỏi đã ngừng dùng, chấm lại
// =============================================================================
const DSAT26J: CourseSpec = {
  code: 'DSAT26J',
  name: 'Cấu trúc dữ liệu và giải thuật',
  description: '<p>Danh sách liên kết, cây, đồ thị, sắp xếp và tìm kiếm.</p>',
  owner: 'gv3',
  status: CourseStatus.ACTIVE,
  schedule: { now: 10, count: 15 },
  students: [hv(1), ...range(41, 69)],
  gradeConfig: { assignmentWeight: 60, quizWeight: 40, missingAsZero: true },
  questions: [
    { content: 'Độ phức tạp tìm kiếm nhị phân trên mảng đã sắp xếp?', choices: ['*O(log n)', 'O(n)', 'O(n log n)', 'O(1)'], difficulty: -0.4 },
    { content: 'Cấu trúc nào hoạt động theo nguyên tắc LIFO?', choices: ['*Ngăn xếp', 'Hàng đợi', 'Cây', 'Đồ thị'], difficulty: -1.2 },
    { content: 'Thuật toán sắp xếp nào ổn định?', choices: ['*Merge sort', 'Quick sort', 'Heap sort', 'Selection sort'], difficulty: 0.9 },
    { content: 'Duyệt cây nhị phân tìm kiếm theo thứ tự nào cho dãy tăng dần?', choices: ['*Trung tự (in-order)', 'Tiền tự', 'Hậu tự', 'Theo mức'], difficulty: 0.2 },
    { content: 'Dijkstra KHÔNG dùng được khi đồ thị có gì?', choices: ['*Cạnh trọng số âm', 'Chu trình', 'Nhiều đỉnh', 'Cạnh vô hướng'], difficulty: 1.0 },
    { content: 'Bảng băm xử lý đụng độ bằng những cách nào? (Chọn tất cả)', choices: ['*Danh sách liên kết (chaining)', '*Dò tuyến tính', 'Sắp xếp lại bảng', 'Xóa phần tử cũ'], difficulty: 0.6 },
    { content: 'Câu hỏi sai đáp án (đã ngừng dùng sau khi chấm lại)', choices: ['*Đáp án A', 'Đáp án B'], retired: true },
    { content: 'Độ phức tạp chèn vào đầu danh sách liên kết đơn?', choices: ['*O(1)', 'O(n)', 'O(log n)', 'O(n²)'], difficulty: -0.6 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Quy định chấm bài', content: '<p>Bài không nộp tính 0. Nộp trễ trừ 20%.</p>' }] },
    {
      title: 'Phần 1: Cấu trúc tuyến tính',
      week: 1,
      lessons: [
        { title: 'Danh sách liên kết', content: '<p>Nút gồm dữ liệu và con trỏ next.</p>' },
        { title: 'Ngăn xếp và hàng đợi', content: '<p>LIFO và FIFO.</p>' },
        { title: 'Slide cũ (đã xóa)', files: [['slide-cu.pdf', 900]], deletedDaysAgo: 12 },
        { title: 'Video cũ (đã xóa)', url: YT, deletedDaysAgo: 1 },
      ],
      assignments: [
        { title: 'Bài tập 1: Cài đặt danh sách liên kết', open: -60, due: -52, regrades: 3, paperGrades: 2 },
        { title: 'Bài tập 1 (bản lỗi – đã xóa)', open: -60, due: -52, deletedDaysAgo: 20, submitRate: 0 },
      ],
      quizzes: [
        {
          title: 'Kiểm tra cấu trúc tuyến tính (đã chấm lại)',
          instructions: '<p>Câu 3 sai đáp án nên giáo viên đã chấm lại: <b>mọi người được trọn điểm câu đó</b>.</p>',
          questions: [1, 7, 6, 0],
          open: -45,
          due: -40,
          duration: 20,
          creditAll: 2,
          review: AnswerReviewMode.AFTER_CLOSE,
        },
      ],
    },
    {
      title: 'Phần 2: Cây và đồ thị',
      week: 7,
      lessons: [{ title: 'Cây nhị phân tìm kiếm', content: '<p>Trái nhỏ hơn, phải lớn hơn.</p>' }, { title: 'Thuật toán Dijkstra', content: '<p>Đường đi ngắn nhất từ một đỉnh.</p>' }],
      assignments: [{ title: 'Bài tập 2: Cài đặt BST (quá hạn – còn nhận bài trễ)', open: -9, due: -1, allowLate: true, cutoff: 5, lateRate: 0.3, submitRate: 0.6, gradedRate: 0.3, skip: [hv(1)] }],
      quizzes: [
        { title: 'Kiểm tra cây & đồ thị', questions: [2, 3, 4, 5], open: -3, due: 4, duration: 25, maxAttempts: 2, grading: AttemptGradingMethod.HIGHEST, participation: 0.6 },
        { title: 'Kiểm tra cũ (đã xóa)', questions: [0, 1], open: -30, due: -25, deletedDaysAgo: 8, participation: 0 },
      ],
    },
    {
      title: 'Phần 3: Sắp xếp nâng cao (đã xóa)',
      week: 12,
      deletedDaysAgo: 3,
      lessons: [{ title: 'Radix sort', content: '<p>Sắp xếp theo cơ số.</p>' }, { title: 'Counting sort', content: '<p>Sắp xếp đếm.</p>' }],
    },
    {
      title: 'Phần 4: Ôn thi (đang ẩn)',
      week: 14,
      hidden: true,
      lessons: [{ title: 'Đề cương ôn thi', content: '<p>Sẽ mở vào tuần 14.</p>' }],
    },
  ],
  scenarios: [
    'THÙNG RÁC dày đặc: chủ đề đã xóa (3 ngày), học liệu xóa 1 / 12 ngày, bài tập xóa 20 ngày, đề xóa 8 ngày → test khôi phục / xóa vĩnh viễn.',
    'Ngân hàng câu hỏi có câu ĐÃ NGỪNG DÙNG (RETIRED); đề đã chấm lại "cho điểm tất cả" câu 3.',
    'Sổ điểm: bài thiếu tính 0, trọng số bài tập 60%, có điểm nhập tay không có bài nộp (nộp giấy), lịch sử sửa điểm nhiều lần.',
  ],
};

// =============================================================================
// 10. PYTT26K — chủ khóa (gv4) đang BỊ KHÓA tài khoản
// =============================================================================
const PYTT26K: CourseSpec = {
  code: 'PYTT26K',
  name: 'Python cho phân tích dữ liệu',
  description: '<p>NumPy, pandas và trực quan hóa dữ liệu.</p>',
  owner: 'gv4',
  status: CourseStatus.ACTIVE,
  schedule: { now: 7, count: 12 },
  students: range(71, 100),
  questions: [
    { content: 'Thư viện nào dùng để xử lý bảng dữ liệu?', choices: ['*pandas', 'requests', 'flask', 'pytest'], difficulty: -1.0 },
    { content: 'df.head() trả về gì?', choices: ['*5 dòng đầu của DataFrame', 'Tên các cột', 'Số dòng', 'Dòng cuối'], difficulty: -0.5 },
    { content: 'Phép toán vector hóa của NumPy nhanh vì?', choices: ['*Thực thi bằng mã C trên mảng liên tục', 'Dùng đa luồng Python', 'Dùng GPU mặc định', 'Bỏ qua kiểu dữ liệu'], difficulty: 0.9 },
    { content: 'Hàm nào gộp hai DataFrame theo cột khóa?', choices: ['*merge', 'concat', 'append', 'pivot'], difficulty: 0.4 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Cài đặt Anaconda', content: '<p>Tải Anaconda và mở Jupyter Notebook.</p>' }] },
    {
      title: 'Chương 1: NumPy & pandas',
      week: 1,
      lessons: [{ title: 'Mảng NumPy', content: '<p>ndarray, broadcasting.</p>' }, { title: 'DataFrame', content: '<p>Đọc CSV, lọc, nhóm.</p>' }, { title: 'Bộ dữ liệu mẫu', files: [['titanic.csv', 61]] }],
      assignments: [{ title: 'Bài tập 1: Phân tích dữ liệu Titanic', open: -30, due: -20 }, { title: 'Bài tập 2: Trực quan hóa doanh số', open: -4, due: 5, submitRate: 0.5 }],
      quizzes: [{ title: 'Kiểm tra pandas', questions: [0, 1, 2, 3], open: -15, due: -10, duration: 20 }],
    },
  ],
  scenarios: ['Chủ khóa gv4 BỊ KHÓA tài khoản: học viên vẫn học / nộp bài bình thường; admin thấy giáo viên bị khóa; bài nộp chờ chấm chưa ai chấm.'],
};

// =============================================================================
// 11. ENGT26L — nội dung tiếng Anh (kiểm tra hiển thị khi đổi ngôn ngữ giao diện)
// =============================================================================
const ENGT26L: CourseSpec = {
  code: 'ENGT26L',
  name: 'Technical English for IT',
  description: '<p>Reading technical documents, writing emails and presenting in English.</p>',
  owner: 'gv2',
  status: CourseStatus.ACTIVE,
  schedule: { now: 5, count: 10 },
  students: [hv(1), ...range(101, 130), hv(140)],
  questions: [
    { content: 'What does "API" stand for?', choices: ['*Application Programming Interface', 'Advanced Program Integration', 'Automatic Protocol Index', 'Applied Programming Internet'], difficulty: -1.0 },
    { content: 'Choose the correct sentence.', choices: ['*The server has been restarted.', 'The server have been restarted.', 'The server has restart.', 'The server restarting.'], difficulty: 0.2 },
    { content: 'Which words are synonyms of "fix"? (Choose all that apply)', choices: ['*repair', '*resolve', 'break', 'deploy'], difficulty: 0.6 },
    { content: '"Deprecated" means…', choices: ['*Still available but no longer recommended', 'Deleted', 'Newly released', 'Faster'], difficulty: 0.8 },
  ],
  modules: [
    { title: 'Chung', lessons: [{ title: 'Course overview', content: '<p>Weekly reading + one presentation at the end of the course.</p>' }] },
    {
      title: 'Unit 1: Reading documentation',
      week: 1,
      lessons: [{ title: 'How to read API docs', content: '<p>Focus on endpoints, parameters and examples.</p>' }, { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' }],
      assignments: [{ title: 'Assignment 1: Summarize a README (150 words)', open: -25, due: -18 }],
      quizzes: [{ title: 'Quiz 1: Vocabulary', questions: [0, 2, 3], open: -20, due: -15, duration: 10, review: AnswerReviewMode.AFTER_CLOSE }],
    },
    {
      title: 'Unit 2: Writing professional emails',
      week: 4,
      lessons: [{ title: 'Email structure', content: '<p>Subject, greeting, body, closing.</p>' }],
      assignments: [{ title: 'Assignment 2: Write a bug report email', open: -2, due: 5, submitRate: 0.4 }],
      quizzes: [{ title: 'Quiz 2: Grammar', questions: [1, 3], open: 1, due: 4 }],
    },
  ],
  announcements: [{ title: 'Presentation topics are available', content: '<p>Please choose your topic before next Friday. Café ☕ & emoji 🎉 test: “quotes” — dashes.</p>', hoursAgo: 28 }],
  scenarios: ['Nội dung TIẾNG ANH + ký tự đặc biệt / emoji → kiểm tra giao diện khi đổi ngôn ngữ (?lang=en).', 'Có học viên họ tên rất dài (hv140) trong lớp.'],
};

// =============================================================================
// 12. DATN26M — lớp nhỏ 5 học viên, tắt tham gia bằng mã
// =============================================================================
const DATN26M: CourseSpec = {
  code: 'DATN26M',
  name: 'Đồ án tốt nghiệp – Nhóm hướng dẫn 05',
  description: '<p>Nhóm hướng dẫn đồ án tốt nghiệp. Báo cáo tiến độ hai tuần một lần.</p>',
  owner: 'gv1',
  status: CourseStatus.ACTIVE,
  joinEnabled: false,
  schedule: { now: 6, count: 16 },
  students: [hv(1), hv(2), ...range(141, 143)],
  gradeConfig: { assignmentWeight: 100, quizWeight: 0 },
  modules: [
    { title: 'Chung', lessons: [{ title: 'Mẫu báo cáo đồ án', files: [['mau-bao-cao-datn.docx', 150]] }] },
    {
      title: 'Báo cáo tiến độ',
      week: 1,
      lessons: [{ title: 'Hướng dẫn viết báo cáo tiến độ', content: '<p>Mỗi báo cáo tối đa 5 trang.</p>' }],
      assignments: [
        { title: 'Báo cáo tiến độ 1', open: -35, due: -28, maxScore: 100 },
        { title: 'Báo cáo tiến độ 2', open: -21, due: -14, maxScore: 100, allowLate: true, lateRate: 0.4 },
        { title: 'Báo cáo tiến độ 3', open: -7, due: 1, maxScore: 100, submitRate: 0.6 },
      ],
    },
  ],
  events: [{ title: 'Họp nhóm hướng dẫn', day: 1, hour: 9, minutes: 60, location: 'Phòng giảng viên C1-02' }],
  scenarios: ['Lớp NHỎ 5 học viên, chỉ có bài tập (trọng số kiểm tra 0%), thang 100 điểm, tắt tham gia bằng mã.'],
};

export const COURSES: CourseSpec[] = [WEBT26A, CSDLT26B, TTNT26C, LTDD26D, MMTT25E, KTPMT24F, UXT26G, EMPTY26H, DSAT26J, PYTT26K, ENGT26L, DATN26M];

/** Lịch cá nhân / việc cần làm */
export const PERSONAL_EVENTS: {
  user: string;
  title: string;
  task?: boolean;
  tagCourse?: string;
  day: number;
  hour?: number;
  minutes?: number;
  location?: string;
  description?: string;
  done?: boolean;
}[] = [
  { user: hv(1), title: 'Học nhóm ôn giữa kỳ Web', tagCourse: 'WEBT26A', day: 1, hour: 19, minutes: 90, location: 'Thư viện tầng 3' },
  { user: hv(1), title: 'Hoàn thành Bài tập 5 React', task: true, tagCourse: 'WEBT26A', day: 2, hour: 21 },
  { user: hv(1), title: 'Đọc trước chương Chuẩn hóa', task: true, tagCourse: 'CSDLT26B', day: -1, hour: 21, done: true },
  { user: hv(1), title: 'Nộp hồ sơ thực tập', task: true, day: -2, hour: 17 },
  { user: hv(1), title: 'Phỏng vấn thực tập (online)', day: 5, hour: 10, minutes: 45, description: 'Link gửi qua email.' },
  { user: hv(2), title: 'Gặp cô Minh Anh hỏi bài', tagCourse: 'WEBT26A', day: 1, hour: 16, minutes: 30 },
  { user: 'gv1', title: 'Chấm Bài tập 4 WEBT26A', task: true, tagCourse: 'WEBT26A', day: 1, hour: 20 },
  { user: 'gv1', title: 'Họp bộ môn', day: 3, hour: 8, minutes: 120, location: 'Phòng A2-301' },
  { user: 'gv1', title: 'Duyệt câu hỏi AI cho TTNT26C', task: true, tagCourse: 'TTNT26C', day: 0, hour: 22 },
  { user: 'gv2', title: 'Soạn đề Quiz 2 tiếng Anh', task: true, tagCourse: 'ENGT26L', day: -3, hour: 20, done: true },
];


