import { BarChart3, Bell, CalendarDays, Megaphone, Trash2, Users } from "lucide-react";
import type { GuideFeature } from "../types";

/** Cụm "Quản lý lớp học" — ảnh khai báo ở scripts/guide-shots/class-management.mjs */
export const CLASS_MANAGEMENT: GuideFeature[] = [
  {
    slug: "manage-members",
    cluster: "class-management",
    roles: ["teacher"],
    icon: Users,
    title: { vi: "Mã khóa học và thành viên lớp", en: "Course code and class members" },
    summary: {
      vi: "Chia sẻ mã khóa học để học viên tự tham gia, tạm ngừng nhận hoặc đổi mã, xem danh sách lớp, gỡ và khôi phục học viên.",
      en: "Share the course code so students can join, pause enrollment or reset the code, view the class list, and remove or restore students.",
    },
    location: {
      vi: "Khóa học → (khóa học) → Thành viên",
      en: "Courses → (course) → Members",
    },
    prerequisites: [
      { vi: "Bạn là giáo viên phụ trách khóa học.", en: "You are the instructor who owns the course." },
      {
        vi: "Khóa học đang diễn ra: khóa đã kết thúc hoặc đã lưu trữ không nhận học viên mới và không đổi được mã.",
        en: "The course is active: closed or archived courses don't accept new students and their code can't be reset.",
      },
    ],
    steps: [
      {
        title: { vi: "Chia sẻ mã khóa học", en: "Share the course code" },
        body: [
          {
            vi: "Mã khóa học hiện trên thẻ khóa học ở trang **Khóa học** và ở đầu trang khóa học (**Mã khóa học: …**). Gửi mã này cho học viên; họ dùng nút **Tham gia bằng mã** để vào lớp.",
            en: "The course code is shown on the course card in **Courses** and at the top of the course page (**Code: …**). Send it to your students; they use **Join with code** to enter the class.",
          },
          {
            vi: "Mỗi khi có học viên mới tham gia bằng mã, bạn nhận một thông báo (gộp theo từng khóa học trong mỗi giờ).",
            en: "Whenever students join with the code you get a notification (grouped per course for each hour).",
          },
        ],
        shot: {
          id: "manage-members-1",
          alt: { vi: "Tab Thành viên của trang khóa học", en: "The Members tab of a course page" },
          callouts: [
            { region: "code", text: { vi: "Mã khóa học để gửi cho học viên.", en: "The course code to give your students." } },
            { region: "regenerate", text: { vi: "Đổi sang mã mới; mã cũ hết hiệu lực ngay.", en: "Reset to a new code; the old one stops working at once." } },
            { region: "tab", text: { vi: "Mở danh sách thành viên.", en: "Open the member list." } },
            { region: "filter", text: { vi: "Học viên đang tham gia hoặc đã gỡ.", en: "Active or removed students." } },
            { region: "search", text: { vi: "Tìm theo họ tên hoặc email.", en: "Search by name or email." } },
            { region: "member", text: { vi: "Bấm tên để xem hồ sơ học viên.", en: "Click a name to view the student's profile." } },
            { region: "remove", text: { vi: "Gỡ học viên khỏi khóa học.", en: "Remove the student from the course." } },
          ],
        },
      },
      {
        title: { vi: "Tạm ngừng nhận học viên hoặc đổi mã", en: "Pause enrollment or reset the code" },
        body: [
          {
            vi: "Ở trang **Khóa học**, bấm nút **⋮** trên thẻ khóa học rồi chọn **Tạm ngừng nhận học viên** và xác nhận **Tạm ngừng**. Mã bị khóa với người mới, học viên trong lớp vẫn học và nộp bài bình thường; thẻ khóa học hiện **Tạm ngừng nhận học viên**. Chọn **Nhận học viên trở lại** khi muốn mở lại.",
            en: "On the **Courses** page, click **⋮** on the course card, choose **Pause enrollment** and confirm with **Pause**. The code no longer admits new students, while current students keep learning and submitting; the card shows **Enrollment paused**. Choose **Resume enrollment** to open it again.",
          },
          {
            vi: "Nếu mã bị lộ ra ngoài lớp, chọn **Đổi mã khóa học** (trong menu **⋮** hoặc nút ở đầu trang khóa học) rồi bấm **Đổi mã**. Mã cũ hết hiệu lực ngay; học viên đang học không bị ảnh hưởng, người mới phải dùng mã mới.",
            en: "If the code has leaked outside the class, choose **Reset course code** (in the **⋮** menu, or the **Reset code** button at the top of the course page) and click **Reset code**. The old code expires immediately; enrolled students are unaffected, new students need the new code.",
          },
        ],
        shot: {
          id: "manage-members-2",
          alt: { vi: "Menu thao tác của thẻ khóa học", en: "The course card's action menu" },
          callouts: [
            { region: "code", text: { vi: "Mã khóa học hiện trên thẻ.", en: "The course code on the card." } },
            { region: "menu", text: { vi: "Mở menu thao tác của khóa học.", en: "Open the course's action menu." } },
            { region: "pause", text: { vi: "Tạm khóa mã với học viên mới.", en: "Stop the code admitting new students." } },
            { region: "regenerate", text: { vi: "Tạo mã khóa học mới.", en: "Generate a new course code." } },
            { region: "paused", text: { vi: "Khóa đang tạm ngừng nhận học viên.", en: "A course with enrollment paused." } },
          ],
        },
      },
      {
        title: { vi: "Gỡ học viên khỏi khóa học", en: "Remove a student" },
        body: [
          {
            vi: "Ở tab **Thành viên**, bấm **Gỡ** trên dòng của học viên rồi xác nhận **Gỡ học viên**. Bài nộp và điểm số trước đó vẫn được giữ lại; học viên nhận thông báo và không thể tự vào lại bằng mã.",
            en: "On the **Members** tab, click **Remove** on the student's row and confirm with **Remove student**. Their earlier submissions and grades are kept; the student is notified and cannot rejoin with the code.",
          },
        ],
      },
      {
        title: { vi: "Khôi phục học viên đã gỡ", en: "Restore a removed student" },
        body: [
          {
            vi: "Chọn bộ lọc **Đã gỡ (…)** để xem học viên đã bị gỡ hoặc đã tự rời khóa, kèm ngày gỡ. Bấm **Khôi phục** để đưa học viên trở lại lớp; bài làm và điểm cũ hiện lại như trước.",
            en: "Choose the **Removed (…)** filter to see students who were removed or left the course, with the date. Click **Restore** to bring a student back; their earlier work and grades reappear.",
          },
        ],
        shot: {
          id: "manage-members-3",
          alt: { vi: "Danh sách học viên đã gỡ", en: "The list of removed students" },
          callouts: [
            { region: "filter", text: { vi: "Xem học viên đã gỡ khỏi khóa.", en: "Show removed students." } },
            { region: "removedOn", text: { vi: "Ngày học viên bị gỡ.", en: "When the student was removed." } },
            { region: "restore", text: { vi: "Đưa học viên trở lại lớp.", en: "Bring the student back into the class." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Học viên có mã tự tham gia lớp khi khóa đang nhận học viên; bạn kiểm soát được ai đang trong lớp và có thể đưa học viên đã gỡ trở lại bất cứ lúc nào.",
      en: "Students with the code join on their own while enrollment is open; you control who is in the class and can bring removed students back at any time.",
    },
    faqs: [
      {
        q: { vi: "Học viên báo mã không dùng được?", en: "A student says the code doesn't work?" },
        a: {
          vi: "Kiểm tra khóa có đang tạm ngừng nhận học viên, đã kết thúc hoặc vừa đổi mã hay không. Học viên từng bị gỡ cũng không vào lại được bằng mã — hãy khôi phục họ ở mục Đã gỡ.",
          en: "Check whether enrollment is paused, the course has ended, or the code was just reset. Students who were removed can't rejoin with the code either — restore them under Removed.",
        },
      },
      {
        q: { vi: "Học viên tự rời khóa có vào lại được không?", en: "Can a student who left the course rejoin?" },
        a: {
          vi: "Có. Học viên tự rời khóa có thể tham gia lại bằng mã; chỉ học viên do giáo viên gỡ mới cần được khôi phục.",
          en: "Yes. Students who left on their own can rejoin with the code; only students removed by the instructor need to be restored.",
        },
      },
    ],
    related: ["join-course", "create-course", "notifications"],
  },
  {
    slug: "announcements",
    cluster: "class-management",
    roles: ["teacher", "student"],
    icon: Megaphone,
    title: { vi: "Thông báo chung của lớp", en: "Class announcements" },
    summary: {
      vi: "Giáo viên đăng, sửa hoặc xóa thông báo trên bảng tin khóa học; học viên đọc thông báo ở đầu trang khóa học và nhận thông báo tức thì.",
      en: "Instructors post, edit or remove announcements on the course board; students read them at the top of the course page and are notified instantly.",
    },
    location: {
      vi: "Khóa học → (khóa học) → Nội dung → Thông báo chung",
      en: "Courses → (course) → Content → Announcements",
    },
    prerequisites: [
      {
        vi: "Chỉ giáo viên phụ trách khóa học mới đăng và sửa được thông báo; khóa học đã lưu trữ thì không thay đổi được.",
        en: "Only the instructor who owns the course can post and edit announcements; archived courses can't be changed.",
      },
    ],
    steps: [
      {
        title: { vi: "Mở bảng tin của khóa học", en: "Open the course board" },
        body: [
          {
            vi: "Vào trang khóa học, tab **Nội dung**. Khung **Thông báo chung** nằm trên cùng, bài mới nhất ở đầu; mỗi bài ghi người đăng, thời điểm đăng và mốc **(đã sửa · …)** nếu đã chỉnh sửa.",
            en: "Open the course page on the **Content** tab. The **Announcements** panel is at the top, newest first; each post shows its author, when it was posted, and **(edited · …)** if it was changed.",
          },
        ],
        shot: {
          id: "announcements-1",
          alt: { vi: "Khung Thông báo chung trên trang khóa học", en: "The Announcements panel on a course page" },
          callouts: [
            { region: "section", text: { vi: "Bảng tin của lớp (số trong ngoặc là tổng số bài).", en: "The class board (the number is the post count)." } },
            { region: "post", text: { vi: "Đăng thông báo mới.", en: "Post a new announcement." } },
            { region: "meta", text: { vi: "Người đăng và thời điểm đăng.", en: "Author and posting time." } },
            { region: "edit", text: { vi: "Sửa tiêu đề hoặc nội dung.", en: "Edit the title or content." } },
            { region: "remove", text: { vi: "Gỡ thông báo khỏi bảng tin.", en: "Take the announcement off the board." } },
          ],
        },
      },
      {
        title: { vi: "Đăng thông báo", en: "Post an announcement" },
        body: [
          {
            vi: "Bấm **Đăng thông báo**, nhập **Tiêu đề** (tối đa 255 ký tự) và **Nội dung**. Trình soạn thảo hỗ trợ định dạng chữ, danh sách, liên kết, bảng và chèn ảnh.",
            en: "Click **Post announcement**, enter a **Title** (up to 255 characters) and the **Content**. The editor supports text formatting, lists, links, tables and images.",
          },
          {
            vi: "Bấm **Đăng thông báo** trong hộp thoại. Mọi học viên đang tham gia khóa học nhận ngay một thông báo loại **Bảng tin**.",
            en: "Click **Post announcement** in the dialog. Every enrolled student immediately receives an **Announcement** notification.",
          },
        ],
        shot: {
          id: "announcements-2",
          alt: { vi: "Hộp thoại đăng thông báo", en: "The post announcement dialog" },
          callouts: [
            { region: "title", text: { vi: "Tiêu đề thông báo (bắt buộc).", en: "Announcement title (required)." } },
            { region: "content", text: { vi: "Nội dung: định dạng chữ, liên kết, ảnh, bảng.", en: "Content: formatting, links, images, tables." } },
            { region: "close", text: { vi: "Đóng mà không đăng.", en: "Close without posting." } },
            { region: "submit", text: { vi: "Đăng và báo cho cả lớp.", en: "Post and notify the class." } },
          ],
        },
        tip: {
          vi: "Khi đang tải ảnh lên, nút đăng tạm khóa và hiện **Đang tải ảnh...**; chờ tải xong rồi đăng.",
          en: "While images upload, the post button is disabled and shows **Uploading images...**; wait for it to finish.",
        },
      },
      {
        title: { vi: "Sửa hoặc xóa thông báo", en: "Edit or remove an announcement" },
        body: [
          {
            vi: "Bấm **⋮** cạnh tiêu đề bài. Chọn **Chỉnh sửa**, sửa nội dung rồi bấm **Lưu thay đổi**: thông báo đã gửi cho học viên hiển thị bản mới, không gửi thêm thông báo.",
            en: "Click **⋮** next to the post title. Choose **Edit**, make your changes and click **Save changes**: notifications already sent show the new version, and no new notification is sent.",
          },
          {
            vi: "Chọn **Xóa thông báo** và xác nhận để gỡ bài khỏi bảng tin; thông báo đã gửi cho học viên cũng được thu hồi.",
            en: "Choose **Remove announcement** and confirm to take the post off the board; the notifications sent to students are withdrawn too.",
          },
        ],
      },
      {
        title: { vi: "Học viên đọc thông báo", en: "How students read announcements" },
        body: [
          {
            vi: "Học viên thấy khung **Thông báo chung** ở đầu tab **Nội dung** của khóa học. Mỗi lần hiện 3 bài, bấm **Xem thêm** để tải bài cũ hơn; ô tìm kiếm trên thanh trên cùng lọc cả thông báo theo tiêu đề và nội dung.",
            en: "Students see the **Announcements** panel at the top of the course's **Content** tab. Three posts are shown at a time; click **Load more** for older ones. The search box in the top bar also filters announcements by title and content.",
          },
          {
            vi: "Bấm vào thông báo **Bảng tin** ở chuông thông báo sẽ mở đúng khóa học và tô sáng bài đăng đó.",
            en: "Clicking an **Announcement** notification in the bell opens the course and highlights that post.",
          },
        ],
        shot: {
          id: "announcements-3",
          alt: { vi: "Bảng tin khóa học từ phía học viên", en: "The course board as a student sees it" },
          callouts: [
            { region: "search", text: { vi: "Tìm trong khóa học, kể cả thông báo.", en: "Search the course, announcements included." } },
            { region: "section", text: { vi: "Thông báo chung của lớp.", en: "The class announcements." } },
            { region: "title", text: { vi: "Bài mới nhất nằm trên cùng.", en: "The newest post is on top." } },
            { region: "meta", text: { vi: "Giáo viên đăng và thời điểm đăng.", en: "Posted by the instructor, with the time." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Thông báo hiện trên bảng tin khóa học và trong mục Thông báo của từng học viên.",
      en: "The announcement appears on the course board and in every student's notifications.",
    },
    faqs: [
      {
        q: { vi: "Học viên mới tham gia sau có xem được thông báo cũ không?", en: "Do students who join later see earlier announcements?" },
        a: {
          vi: "Có. Bảng tin hiển thị mọi thông báo còn hiệu lực của khóa học cho tất cả học viên đang tham gia.",
          en: "Yes. The board shows all current announcements of the course to every enrolled student.",
        },
      },
    ],
    related: ["notifications", "calendar", "course-content"],
  },
  {
    slug: "calendar",
    cluster: "class-management",
    roles: ["teacher", "student"],
    icon: CalendarDays,
    title: { vi: "Lịch học, sự kiện và việc cần làm", en: "Calendar, events and tasks" },
    summary: {
      vi: "Xem hạn nộp bài và hạn làm kiểm tra tự động trên lịch, tạo sự kiện cho cả lớp, sự kiện cá nhân và việc cần làm.",
      en: "See assignment and quiz deadlines on the calendar automatically, and create class events, personal events and tasks.",
    },
    location: { vi: "Thanh bên trái → Lịch", en: "Left sidebar → Calendar" },
    prerequisites: [{ vi: "Đã đăng nhập bằng tài khoản giáo viên hoặc học viên.", en: "You are signed in as an instructor or a student." }],
    steps: [
      {
        title: { vi: "Xem việc sắp tới và lịch tháng", en: "Check what's coming up and the monthly view" },
        body: [
          {
            vi: "Bấm **Lịch** ở thanh bên trái. Khung **Sắp tới** liệt kê các mục trong **7 ngày tới**, **30 ngày tới**, **3 tháng tới** hoặc mục **Quá hạn**, sắp xếp **Theo ngày** hoặc **Theo khóa học**, kèm nút đi thẳng tới việc cần làm (vd. **Nộp bài**, **Làm bài**, **Xem bài nộp**).",
            en: "Click **Calendar** in the left sidebar. The **Upcoming** panel lists items for the **Next 7 days**, **Next 30 days**, **Next 3 months** or **Overdue**, sorted **By date** or **By course**, with a button that goes straight to the work (e.g. **Submit**, **Start quiz**, **Submissions**).",
          },
          {
            vi: "Khung **Lịch tháng** hiển thị từng ngày; bấm vào một ngày để xem danh sách bên dưới. Lọc theo khóa học và bấm các nhãn **Bài tập**, **Đề kiểm tra**, **Sự kiện lớp**, **Cá nhân**, **Việc cần làm** để ẩn/hiện từng loại.",
            en: "The **Monthly calendar** shows each day; click a day to list its items below. Filter by course and click the **Assignment**, **Quiz**, **Course event**, **Personal** and **Task** chips to show or hide each type.",
          },
          {
            vi: "Bài tập và đề kiểm tra đã đăng tự hiện trên lịch ở ngày mở (**Bắt đầu**) và hạn chót (**Kết thúc**); học viên được gia hạn sẽ thấy hạn riêng của mình. Các mục này không sửa trên lịch mà sửa ngay trong bài tập / đề kiểm tra.",
            en: "Published assignments and quizzes appear automatically on their opening day (**Starts**) and deadline (**Ends**); students with an extension see their own deadline. These items aren't edited on the calendar but in the assignment or quiz itself.",
          },
        ],
        shot: {
          id: "calendar-1",
          alt: { vi: "Trang Lịch của giáo viên", en: "The instructor's Calendar page" },
          callouts: [
            { region: "upcoming", text: { vi: "Các mục sắp đến hạn.", en: "Items coming up soon." } },
            { region: "range", text: { vi: "Chọn khoảng thời gian hoặc mục quá hạn.", en: "Pick a time range or overdue items." } },
            { region: "action", text: { vi: "Đi thẳng tới bài tập, đề kiểm tra hoặc sự kiện.", en: "Jump to the assignment, quiz or event." } },
            { region: "courseFilter", text: { vi: "Chỉ xem lịch của một khóa học.", en: "Show one course only." } },
            { region: "add", text: { vi: "Thêm sự kiện hoặc việc cần làm.", en: "Add an event or a task." } },
            { region: "kinds", text: { vi: "Bấm để ẩn/hiện từng loại mục.", en: "Click to show or hide each type." } },
          ],
        },
      },
      {
        title: { vi: "Giáo viên: tạo sự kiện cho cả lớp", en: "Instructors: create a class event" },
        body: [
          {
            vi: "Bấm **Thêm sự kiện** (hoặc **Thêm vào ngày này** dưới lịch tháng). Trong hộp thoại **Thêm vào lịch**, giữ thẻ **Sự kiện**, nhập **Tiêu đề sự kiện**, chọn **Phạm vi hiển thị** là **Khóa học** (cả lớp đều thấy) rồi chọn **Khóa học**.",
            en: "Click **New event** (or **Add on this day** below the monthly view). In the **Add to calendar** dialog keep the **Event** tab, enter the **Event title**, set **Visibility** to **Course** (visible to the whole class) and pick the **Course**.",
          },
          {
            vi: "Tùy chọn **Gắn với hoạt động** để học viên bấm mở thẳng bài học, bài tập hoặc đề kiểm tra. Chọn **Ngày bắt đầu**, **Giờ bắt đầu** và **Thời lượng** (**Chỉ mốc giờ bắt đầu**, **Theo số phút** hoặc **Đến ngày giờ cụ thể**), thêm **Địa điểm / liên kết phòng học** và **Ghi chú**, rồi bấm **Lưu vào lịch**.",
            en: "Optionally choose a **Linked activity** so students can jump straight to a lesson, assignment or quiz. Set the **Start date**, **Start time** and **Duration** (**Point in time**, **Duration (minutes)** or **Until specific date & time**), add a **Location / meeting link** and **Notes**, then click **Save**.",
          },
        ],
        shot: {
          id: "calendar-2",
          alt: { vi: "Hộp thoại thêm sự kiện khóa học", en: "Adding a course event" },
          callouts: [
            { region: "type", text: { vi: "Chọn Sự kiện hoặc Việc cần làm.", en: "Choose Event or Task." } },
            { region: "scope", text: { vi: "Khóa học: cả lớp thấy; Cá nhân: chỉ bạn thấy.", en: "Course: whole class sees it; Personal: only you." } },
            { region: "course", text: { vi: "Khóa học nhận sự kiện.", en: "The course the event belongs to." } },
            { region: "link", text: { vi: "Gắn bài học / bài tập / đề kiểm tra (tùy chọn).", en: "Link a lesson, assignment or quiz (optional)." } },
            { region: "duration", text: { vi: "Cách tính thời lượng sự kiện.", en: "How the event's length is set." } },
            { region: "save", text: { vi: "Lưu và báo cho học viên.", en: "Save and notify students." } },
          ],
        },
        tip: {
          vi: "Học viên nhận thông báo khi có sự kiện lớp mới, khi bạn dời giờ hoặc đổi địa điểm, và khi bạn xóa sự kiện chưa diễn ra.",
          en: "Students are notified when a class event is created, when you change its time or location, and when you delete an event that hasn't happened yet.",
        },
        warning: {
          vi: "Khóa học đã kết thúc không tạo thêm được sự kiện mới; khóa đã lưu trữ thì không tạo hay sửa sự kiện được.",
          en: "Closed courses can't get new events; archived courses can't have events created or edited.",
        },
      },
      {
        title: { vi: "Thêm sự kiện cá nhân hoặc việc cần làm", en: "Add a personal event or a task" },
        body: [
          {
            vi: "Học viên và giáo viên đều có thể ghi lịch riêng: bấm **Thêm sự kiện**, chọn thẻ **Sự kiện** (với giáo viên: phạm vi **Cá nhân**) hoặc thẻ **Việc cần làm**. Mục cá nhân chỉ hiện trên lịch của bạn; có thể **Gắn thẻ khóa học** để dễ lọc.",
            en: "Students and instructors can both keep their own entries: click **New event**, choose the **Event** tab (instructors: **Personal** visibility) or the **Task** tab. Personal items are only on your calendar; add a **Course tag** to filter them easily.",
          },
          {
            vi: "Đánh dấu việc cần làm đã xong bằng ô tích trên lịch hoặc nút **Đánh dấu hoàn thành** trong chi tiết.",
            en: "Tick a task off on the calendar, or use **Mark complete** in its details.",
          },
        ],
        shot: {
          id: "calendar-3",
          alt: { vi: "Học viên thêm việc cần làm", en: "A student adding a task" },
          callouts: [
            { region: "type", text: { vi: "Thẻ Việc cần làm đang chọn.", en: "The Task tab is selected." } },
            { region: "title", text: { vi: "Nội dung công việc (bắt buộc).", en: "Task title (required)." } },
            { region: "tag", text: { vi: "Gắn thẻ khóa học (tùy chọn).", en: "Course tag (optional)." } },
            { region: "start", text: { vi: "Ngày và giờ bắt đầu.", en: "Start date and time." } },
            { region: "save", text: { vi: "Lưu vào lịch của bạn.", en: "Save to your calendar." } },
          ],
        },
      },
      {
        title: { vi: "Xem chi tiết, sửa hoặc xóa", en: "View, edit or delete an item" },
        body: [
          {
            vi: "Bấm vào một mục trên lịch để mở chi tiết: thời gian, khóa học, địa điểm, ghi chú. Mục do bạn tạo có nút **Chỉnh sửa** và **Xóa**; **Vào khóa học** mở trang khóa học. Với hạn nộp / hạn làm bài, chi tiết còn cho biết tình trạng nộp bài của bạn (học viên) hoặc số học viên đã nộp (giáo viên).",
            en: "Click an item to open its details: time, course, location, notes. Items you created have **Edit** and **Delete**; **Open course** goes to the course page. For deadlines, the details also show your submission status (students) or how many students have submitted (instructors).",
          },
        ],
        shot: {
          id: "calendar-4",
          alt: { vi: "Chi tiết một sự kiện lớp", en: "Details of a class event" },
          callouts: [
            { region: "kind", text: { vi: "Loại mục: sự kiện lớp.", en: "Item type: course event." } },
            { region: "course", text: { vi: "Khóa học của sự kiện.", en: "The event's course." } },
            { region: "remove", text: { vi: "Xóa sự kiện (không hoàn tác được).", en: "Delete the event (cannot be undone)." } },
            { region: "edit", text: { vi: "Sửa thời gian, địa điểm, ghi chú.", en: "Change time, location, notes." } },
            { region: "open", text: { vi: "Mở trang khóa học.", en: "Open the course page." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Mọi hạn chót, buổi học và việc riêng của bạn nằm trên cùng một lịch, theo múi giờ hiển thị ở đầu lịch tháng.",
      en: "All your deadlines, class sessions and personal tasks sit on one calendar, in the time zone shown above the monthly view.",
    },
    faqs: [
      {
        q: { vi: "Vì sao tôi không sửa được hạn nộp trên lịch?", en: "Why can't I edit a deadline on the calendar?" },
        a: {
          vi: "Hạn nộp và hạn làm bài được lấy tự động từ bài tập / đề kiểm tra. Hãy đổi thời hạn trong bài tập hoặc đề kiểm tra, lịch sẽ cập nhật theo.",
          en: "Deadlines come from the assignment or quiz itself. Change the dates there and the calendar follows.",
        },
      },
      {
        q: { vi: "Học viên có tạo được sự kiện cho cả lớp không?", en: "Can students create events for the whole class?" },
        a: {
          vi: "Không. Học viên chỉ tạo được sự kiện và việc cần làm cá nhân; sự kiện lớp do giáo viên phụ trách tạo.",
          en: "No. Students can only create personal events and tasks; class events are created by the course instructor.",
        },
      },
    ],
    related: ["notifications", "grades-and-todo", "create-assignment"],
  },
  {
    slug: "notifications",
    cluster: "class-management",
    roles: ["teacher", "student"],
    icon: Bell,
    title: { vi: "Thông báo trong ứng dụng", en: "In-app notifications" },
    summary: {
      vi: "Nhận thông báo tức thì về bài mới, lịch, điểm, bài nộp và thành viên; lọc, đánh dấu đã đọc và mở thẳng tới nội dung liên quan.",
      en: "Get instant notifications about new work, schedule changes, grades, submissions and members; filter them, mark them read and jump to the related item.",
    },
    location: {
      vi: "Thanh trên cùng → Chuông thông báo; Thanh bên trái → Thông báo",
      en: "Top bar → Notification bell; Left sidebar → Notifications",
    },
    steps: [
      {
        title: { vi: "Xem nhanh bằng chuông thông báo", en: "Check the notification bell" },
        body: [
          {
            vi: "Số đỏ trên chuông ở thanh trên cùng là số thông báo chưa đọc. Thông báo đến theo thời gian thực: khi có thông báo mới, một ô **Thông báo mới** hiện ở góc dưới bên trái trong vài giây.",
            en: "The red badge on the bell in the top bar counts unread notifications. They arrive in real time: when one comes in, a **New notification** pop-up shows in the bottom-left corner for a few seconds.",
          },
          {
            vi: "Bấm chuông để xem các thông báo gần đây theo **Tất cả** hoặc **Chưa đọc**. Bấm một thông báo để mở đúng bài tập, đề kiểm tra, bài đăng hoặc sự kiện liên quan — thông báo được đánh dấu đã đọc.",
            en: "Click the bell to see recent notifications under **All** or **Unread**. Click one to open the related assignment, quiz, post or event — it is marked as read.",
          },
        ],
        shot: {
          id: "notifications-1",
          alt: { vi: "Bảng thông báo mở từ chuông", en: "The notification panel opened from the bell" },
          callouts: [
            { region: "bell", text: { vi: "Chuông và số thông báo chưa đọc.", en: "The bell and unread count." } },
            { region: "tabs", text: { vi: "Xem tất cả hoặc chỉ thông báo chưa đọc.", en: "Show all or only unread." } },
            { region: "markAll", text: { vi: "Đánh dấu đã đọc toàn bộ.", en: "Mark everything as read." } },
            { region: "item", text: { vi: "Bấm để mở nội dung liên quan.", en: "Click to open the related item." } },
            { region: "viewAll", text: { vi: "Mở trang Thông báo đầy đủ.", en: "Open the full Notifications page." } },
          ],
        },
      },
      {
        title: { vi: "Quản lý trên trang Thông báo", en: "Manage them on the Notifications page" },
        body: [
          {
            vi: "Bấm **Xem tất cả thông báo** hoặc mục **Thông báo** ở thanh bên trái. Lọc theo trạng thái (**Tất cả** / **Chưa đọc**), theo loại (vd. **Bài nộp mới**, **Bảng tin**, **Điểm số**) hoặc theo khóa học ở khung **Theo khóa học**; ô tìm kiếm trên thanh trên cùng tìm trong tiêu đề và nội dung.",
            en: "Click **View all notifications** or **Notifications** in the left sidebar. Filter by status (**All** / **Unread**), by type (e.g. **New submission**, **Announcement**, **Grade**) or by course in the **By course** panel; the search box in the top bar searches titles and messages.",
          },
          {
            vi: "Rê chuột lên một thông báo và bấm **⋯** để **Đánh dấu đã đọc** / **Đánh dấu chưa đọc** hoặc **Gỡ thông báo**. Nút **Đánh dấu đã đọc tất cả** trong khung **Tổng quan** đọc hết một lần.",
            en: "Hover a notification and click **⋯** to **Mark as read** / **Mark as unread** or **Remove notification**. **Mark all as read** in the **Summary** panel clears everything at once.",
          },
        ],
        shot: {
          id: "notifications-2",
          alt: { vi: "Trang Thông báo", en: "The Notifications page" },
          callouts: [
            { region: "search", text: { vi: "Tìm trong thông báo.", en: "Search notifications." } },
            { region: "status", text: { vi: "Lọc tất cả / chưa đọc.", en: "Filter all / unread." } },
            { region: "types", text: { vi: "Lọc theo loại thông báo.", en: "Filter by notification type." } },
            { region: "options", text: { vi: "Đánh dấu đã đọc/chưa đọc hoặc gỡ.", en: "Mark read/unread or remove." } },
            { region: "summary", text: { vi: "Tổng số, chưa đọc, đã đọc; đọc tất cả.", en: "Total, unread, read; mark all read." } },
            { region: "byCourse", text: { vi: "Lọc theo khóa học.", en: "Filter by course." } },
          ],
        },
      },
      {
        title: { vi: "Những sự kiện nào có thông báo", en: "What triggers a notification" },
        body: [
          {
            vi: "**Học viên** được báo khi giáo viên đăng học liệu, bài tập, đề kiểm tra mới, đăng thông báo chung, tạo / dời / hủy sự kiện lớp, đổi lịch hoặc gia hạn bài, công bố điểm, và khi bạn bị gỡ hoặc được thêm lại vào khóa học.",
            en: "**Students** are notified when the instructor publishes new materials, assignments or quizzes, posts an announcement, creates / reschedules / cancels a class event, changes a schedule or grants an extension, releases grades, and when they are removed from or restored to a course.",
          },
          {
            vi: "**Giáo viên** được báo khi học viên nộp hoặc cập nhật bài (gộp theo bài tập trong mỗi giờ) và khi có học viên mới tham gia bằng mã (gộp theo khóa học trong mỗi giờ).",
            en: "**Instructors** are notified when students submit or update work (grouped per assignment each hour) and when new students join with the code (grouped per course each hour).",
          },
        ],
      },
    ],
    faqs: [
      {
        q: { vi: "Thông báo cũ có bị xóa không?", en: "Are old notifications deleted?" },
        a: {
          vi: "Có. Thông báo đã đọc được tự xóa sau 90 ngày; mọi thông báo (kể cả chưa đọc) được xóa sau 365 ngày.",
          en: "Yes. Read notifications are removed automatically after 90 days; all notifications (even unread ones) after 365 days.",
        },
      },
      {
        q: { vi: "Bấm thông báo thì báo \"Nội dung không còn khả dụng\"?", en: "A notification says \"Content no longer available\"?" },
        a: {
          vi: "Nội dung đã bị gỡ (vd. bài đã chuyển vào thùng rác) hoặc bạn không còn trong khóa học đó.",
          en: "The item has been removed (e.g. moved to the trash) or you are no longer in that course.",
        },
      },
    ],
    related: ["announcements", "calendar", "profile-settings"],
  },
  {
    slug: "learning-analysis",
    cluster: "class-management",
    roles: ["teacher"],
    icon: BarChart3,
    title: { vi: "Tình hình học tập và phân tích bằng AI", en: "Class analytics and AI insights" },
    summary: {
      vi: "Theo dõi học viên theo kịp hay cần hỗ trợ, nhờ AI nhận xét và gợi ý việc nên làm, rồi lập nhóm theo dõi và kiểm tra lại kết quả.",
      en: "See which students are on track or need support, get AI insights and recommended actions, then set up follow-up groups and re-check their results.",
    },
    location: {
      vi: "Khóa học → (khóa học) → Tình hình học tập",
      en: "Courses → (course) → Analytics",
    },
    prerequisites: [
      { vi: "Bạn là giáo viên phụ trách khóa học (tab này chỉ hiện với chủ khóa học).", en: "You own the course (only the course owner sees this tab)." },
      {
        vi: "Lớp đã có bài được chấm hoặc bài quá hạn; nếu chưa, trạng thái lớp là **Chưa đủ dữ liệu**.",
        en: "The class has graded or past-due work; otherwise the status is **Insufficient data**.",
      },
    ],
    steps: [
      {
        title: { vi: "Đọc tổng quan của lớp", en: "Read the class overview" },
        body: [
          {
            vi: "Mở tab **Tình hình học tập**. Nhãn trạng thái (**Ổn định**, **Cần lưu ý**, **Đáng lo ngại** hoặc **Chưa đủ dữ liệu**) cho biết mức độ chung, kèm số học viên cần hỗ trợ và vấn đề nổi bật nhất.",
            en: "Open the **Analytics** tab. The status label (**Healthy**, **Needs attention**, **At risk** or **Insufficient data**) gives the overall picture, with the number of students needing support and the top issue.",
          },
          {
            vi: "Bốn thẻ **Theo kịp lớp**, **Cần hỗ trợ**, **Quá hạn chưa nộp**, **Chờ chấm** là số liệu tính từ điểm và bài nộp; bấm một thẻ để lọc danh sách học viên bên dưới.",
            en: "The four cards **On track**, **Needs support**, **Past-due missing** and **Awaiting grade** are computed from grades and submissions; click a card to filter the student list below.",
          },
        ],
        shot: {
          id: "learning-analysis-1",
          alt: { vi: "Tổng quan tình hình học tập của lớp", en: "The class analytics overview" },
          callouts: [
            { region: "health", text: { vi: "Trạng thái chung của lớp.", en: "Overall class status." } },
            { region: "headline", text: { vi: "Vấn đề nổi bật nhất hiện tại.", en: "The most pressing issue." } },
            { region: "refresh", text: { vi: "Cập nhật số liệu và nhờ AI phân tích.", en: "Refresh figures and run the AI analysis." } },
            { region: "onTrack", text: { vi: "Học viên theo kịp lớp.", en: "Students on track." } },
            { region: "support", text: { vi: "Học viên điểm thấp, hổng kỹ năng hoặc trễ hạn.", en: "Low scores, skill gaps or late work." } },
            { region: "overdue", text: { vi: "Học viên còn bài quá hạn chưa nộp.", en: "Students with past-due work missing." } },
            { region: "pending", text: { vi: "Số bài đang chờ chấm.", en: "Work waiting to be graded." } },
          ],
        },
      },
      {
        title: { vi: "Nhờ AI phân tích", en: "Run the AI analysis" },
        body: [
          {
            vi: "Bấm **Cập nhật & phân tích**. Hệ thống làm mới số liệu và, nếu có dữ liệu mới, gửi cho AI để viết **Nhận xét từ AI** cùng gợi ý **Việc nên làm** và **Cách theo dõi**. Thanh tiến trình hiện trong lúc AI chạy và có thể hủy.",
            en: "Click **Refresh & analyze**. The figures are refreshed and, if there is new data, sent to the AI, which writes **AI insights** with a **Recommended action** and **How to measure**. A progress bar shows while it runs and can be cancelled.",
          },
          {
            vi: "Mỗi lần phân tích dùng một lượt trong hạn mức AI hằng ngày (hiện ngay dưới nút). Nếu số liệu chưa đổi so với lần phân tích trước, hệ thống chỉ báo lại thời điểm đó mà không gọi AI.",
            en: "Each analysis uses one call from your daily AI allowance (shown below the button). If nothing has changed since the last analysis, you are told when it ran and the AI isn't called again.",
          },
        ],
      },
      {
        title: { vi: "Xử lý các ưu tiên và lập nhóm theo dõi", en: "Act on priorities and track a group" },
        body: [
          {
            vi: "Khung **Ưu tiên trước buổi học tới** xếp các vấn đề theo chủ đề, kèm số học viên bị ảnh hưởng và **AI gợi ý** (sau khi đã phân tích). Mở **Bằng chứng & cách theo dõi** để xem các bài làm căn cứ; bấm **Xem … học viên** để lọc đúng những học viên đó.",
            en: "**Priorities before next session** lists issues by topic, with the number of affected students and an **AI recommendation** (once analysed). Open **Evidence & measurement** to see the work behind it; click **View … student(s)** to filter to those students.",
          },
          {
            vi: "Bấm **Theo dõi & kiểm tra lại**, ghi **Kế hoạch hỗ trợ** (tối đa 1000 ký tự) rồi bấm **Bắt đầu theo dõi**. Nhóm xuất hiện ở mục **Nhóm đang theo dõi**; khi có đề kiểm tra mới trong cùng chủ đề (mở sau khi tạo nhóm), chọn đề đó làm bài kiểm tra lại để so sánh kết quả trước và sau, rồi bấm **Cập nhật kết quả**.",
            en: "Click **Track & re-check**, write an **Intervention plan** (up to 1000 characters) and click **Start tracking group**. The group appears under **Active follow-ups**; when a new quiz in the same topic opens after the group was created, select it as the follow-up quiz to compare results before and after, and click **Refresh results**.",
          },
        ],
        shot: {
          id: "learning-analysis-2",
          alt: { vi: "Một vấn đề ưu tiên và biểu mẫu lập nhóm theo dõi", en: "A priority finding and the follow-up form" },
          callouts: [
            { region: "finding", text: { vi: "Chủ đề và loại vấn đề.", en: "Topic and type of issue." } },
            { region: "evidence", text: { vi: "Bài làm dùng làm bằng chứng.", en: "The work used as evidence." } },
            { region: "students", text: { vi: "Lọc danh sách theo học viên bị ảnh hưởng.", en: "Filter to the affected students." } },
            { region: "track", text: { vi: "Mở biểu mẫu lập nhóm theo dõi.", en: "Open the follow-up form." } },
            { region: "plan", text: { vi: "Kế hoạch hỗ trợ của bạn.", en: "Your intervention plan." } },
            { region: "start", text: { vi: "Tạo nhóm theo dõi.", en: "Create the follow-up group." } },
          ],
        },
      },
      {
        title: { vi: "Xem chi tiết từng học viên", en: "Look at individual students" },
        body: [
          {
            vi: "**Bản đồ nhiệt học tập** cho thấy điểm trung bình của từng học viên theo chủ đề, tô màu **Từ 70%**, **50% – dưới 70%**, **Dưới 50%**; dấu × là còn bài quá hạn chưa nộp. Bấm tên hoặc ô điểm để xem bài chờ chấm, bài quá hạn, điểm từng bài và câu làm sai. Phía dưới, **Chi tiết theo chủ đề** tổng hợp mức tham gia từng hoạt động.",
            en: "The **Learning mastery heatmap** shows each student's average per topic, coloured **70%+**, **50% – <70%** and **Below 50%**; × marks past-due missing work. Click a name or cell to see pending and past-due work, item scores and missed questions. Below, **Breakdown by topic** summarises participation in each activity.",
          },
        ],
        shot: {
          id: "learning-analysis-3",
          alt: { vi: "Bản đồ nhiệt học tập", en: "The learning mastery heatmap" },
          callouts: [
            { region: "legend", text: { vi: "Chú giải màu điểm.", en: "Score colour legend." } },
            { region: "search", text: { vi: "Tìm học viên theo tên.", en: "Find a student by name." } },
            { region: "student", text: { vi: "Bấm tên để xem chi tiết.", en: "Click a name for details." } },
            { region: "cell", text: { vi: "Điểm trung bình theo chủ đề.", en: "Average score for the topic." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Bạn biết học viên nào cần hỗ trợ ở chủ đề nào, có kế hoạch cho buổi học tới và đo được hiệu quả sau khi kiểm tra lại.",
      en: "You know which students need help on which topic, have a plan for the next session, and can measure the effect after the re-check.",
    },
    faqs: [
      {
        q: { vi: "Số liệu có phụ thuộc vào AI không?", en: "Do the figures depend on the AI?" },
        a: {
          vi: "Không. Trạng thái lớp, các thẻ số liệu, ưu tiên và bản đồ nhiệt được tính trực tiếp từ điểm và bài nộp; AI chỉ viết nhận xét và gợi ý dựa trên các số liệu đó.",
          en: "No. Status, metric cards, priorities and the heatmap are computed from grades and submissions; the AI only writes insights and suggestions based on them.",
        },
      },
    ],
    related: ["gradebook", "quiz-analysis", "create-quiz"],
  },
  {
    slug: "trash",
    cluster: "class-management",
    roles: ["teacher"],
    icon: Trash2,
    title: { vi: "Thùng rác của khóa học", en: "Course trash" },
    summary: {
      vi: "Khôi phục chủ đề, học liệu, bài tập và đề kiểm tra đã xóa trong vòng 30 ngày; sau đó mục được tự xóa hẳn.",
      en: "Restore deleted topics, materials, assignments and quizzes within 30 days; after that they are permanently deleted automatically.",
    },
    location: { vi: "Khóa học → (khóa học) → Thùng rác", en: "Courses → (course) → Trash" },
    prerequisites: [{ vi: "Bạn là giáo viên phụ trách khóa học (tab chỉ hiện với chủ khóa học).", en: "You own the course (only the course owner sees this tab)." }],
    steps: [
      {
        title: { vi: "Mở thùng rác", en: "Open the trash" },
        body: [
          {
            vi: "Khi bạn xóa một chủ đề, học liệu, bài tập hoặc đề kiểm tra trong khóa học, mục đó chuyển vào tab **Thùng rác** và được giữ **30 ngày**. Bảng cho biết loại mục, **Thuộc chủ đề**, **Thời điểm xóa** (và người xóa) cùng ngày **Xóa hẳn**.",
            en: "When you delete a topic, material, assignment or quiz, it moves to the **Trash** tab and is kept for **30 days**. The table shows the item type, its **Topic**, when it was **Deleted** (and by whom), and the **Permanent deletion** date.",
          },
        ],
        shot: {
          id: "trash-1",
          alt: { vi: "Tab Thùng rác của khóa học", en: "The course Trash tab" },
          callouts: [
            { region: "retention", text: { vi: "Mục đã xóa được giữ 30 ngày.", en: "Deleted items are kept for 30 days." } },
            { region: "item", text: { vi: "Loại và tên mục; chủ đề kèm số mục bên trong.", en: "Type and name; topics list what they contain." } },
            { region: "deleted", text: { vi: "Thời điểm xóa và người xóa.", en: "When and by whom it was deleted." } },
            { region: "purgeAt", text: { vi: "Ngày mục sẽ bị xóa hẳn.", en: "When it will be deleted for good." } },
            { region: "restore", text: { vi: "Đưa mục về chủ đề cũ.", en: "Put the item back in its topic." } },
            { region: "purge", text: { vi: "Xóa ngay, không khôi phục được.", en: "Delete now, cannot be undone." } },
          ],
        },
      },
      {
        title: { vi: "Khôi phục mục đã xóa", en: "Restore a deleted item" },
        body: [
          {
            vi: "Bấm **Khôi phục** trên dòng của mục. Mục trở lại đúng chủ đề cũ (ở cuối chủ đề). Khôi phục một chủ đề sẽ đưa về cả các mục bị xóa cùng chủ đề đó.",
            en: "Click **Restore** on the item's row. It goes back into its original topic (at the end of the topic). Restoring a topic also brings back the items deleted with it.",
          },
          {
            vi: "Nếu dòng ghi **Chủ đề này cũng đang trong thùng rác**, hãy khôi phục chủ đề chứa mục đó trước.",
            en: "If the row says **This topic is also in the trash**, restore the containing topic first.",
          },
        ],
      },
      {
        title: { vi: "Xóa vĩnh viễn", en: "Delete permanently" },
        body: [
          {
            vi: "Bấm **Xóa vĩnh viễn** và xác nhận để xóa hẳn ngay một mục. Mục còn bài nộp, lượt làm hoặc điểm không xóa vĩnh viễn được và vẫn nằm trong thùng rác.",
            en: "Click **Delete permanently** and confirm to remove an item for good right away. Items that still have submissions, attempts or grades can't be permanently deleted and stay in the trash.",
          },
          {
            vi: "Không cần dọn tay: mỗi đêm hệ thống tự xóa hẳn các mục đã quá 30 ngày, trừ mục còn dữ liệu học tập.",
            en: "No manual clean-up needed: every night the system permanently deletes items older than 30 days, except those that still hold learning data.",
          },
        ],
        warning: {
          vi: "Mục đã xóa vĩnh viễn không thể khôi phục.",
          en: "Permanently deleted items cannot be restored.",
        },
      },
    ],
    outcome: {
      vi: "Nội dung xóa nhầm được đưa lại khóa học; điểm và bài nộp của học viên không bao giờ bị mất do dọn thùng rác.",
      en: "Content deleted by mistake goes back into the course; student grades and submissions are never lost when the trash is cleaned up.",
    },
    faqs: [
      {
        q: { vi: "Học viên có thấy mục trong thùng rác không?", en: "Can students see items in the trash?" },
        a: {
          vi: "Không. Mục trong thùng rác bị ẩn khỏi khóa học và lịch của học viên cho đến khi được khôi phục.",
          en: "No. Trashed items are hidden from the course and the students' calendar until restored.",
        },
      },
    ],
    related: ["course-content", "create-assignment", "create-quiz"],
  },
];
