import { KeyRound, LogIn, UserCog, UserPlus } from "lucide-react";
import type { GuideFeature } from "../types";

/** Cụm "Bắt đầu" — ảnh khai báo ở scripts/guide-shots/getting-started.mjs */
export const GETTING_STARTED: GuideFeature[] = [
  {
    slug: "create-account",
    cluster: "getting-started",
    roles: ["teacher", "student"],
    icon: UserPlus,
    title: { vi: "Đăng ký tài khoản", en: "Create an account" },
    summary: {
      vi: "Tạo tài khoản giáo viên hoặc học viên bằng email và kích hoạt bằng mã xác thực gửi qua email.",
      en: "Create an instructor or student account with your email and activate it with a code sent to your inbox.",
    },
    location: { vi: "Trang chủ → Đăng ký", en: "Home page → Sign up" },
    prerequisites: [
      { vi: "Một địa chỉ email bạn đang sử dụng để nhận mã xác thực.", en: "An email address you can access to receive the verification code." },
    ],
    steps: [
      {
        title: { vi: "Chọn vai trò", en: "Choose your role" },
        body: [
          {
            vi: "Bấm **Đăng ký** ở góc trên bên phải trang chủ. Chọn **Học viên** nếu bạn tham gia học, hoặc **Giáo viên** nếu bạn tạo và giảng dạy khóa học.",
            en: "Click **Sign up** in the top-right corner of the home page. Choose **Student** if you are joining classes, or **Instructor** if you create and teach courses.",
          },
        ],
        shot: {
          id: "create-account-1",
          alt: { vi: "Màn hình chọn vai trò khi đăng ký", en: "Choosing a role when signing up" },
          callouts: [
            { region: "student", text: { vi: "Tài khoản học viên: tham gia khóa học, nộp bài, làm bài kiểm tra.", en: "Student account: join courses, submit work, take quizzes." } },
            { region: "teacher", text: { vi: "Tài khoản giáo viên: tạo khóa học, giao bài, chấm điểm.", en: "Instructor account: create courses, set work, grade." } },
            { region: "login", text: { vi: "Đã có tài khoản thì chuyển sang đăng nhập.", en: "Already registered? Go to sign in." } },
          ],
        },
        tip: {
          vi: "Vai trò quyết định các chức năng bạn thấy sau khi đăng nhập. Nếu chọn nhầm, bấm **Đổi vai trò** ở bước sau để chọn lại.",
          en: "Your role decides which features you see after signing in. If you pick the wrong one, click **Change role** on the next step.",
        },
      },
      {
        title: { vi: "Điền thông tin tài khoản", en: "Fill in your account details" },
        body: [
          {
            vi: "Nhập **Họ và tên**, **Email** và **Mật khẩu** (8–64 ký tự, có chữ hoa, chữ thường và số), rồi nhập lại mật khẩu để xác nhận.",
            en: "Enter your **Full name**, **Email** and **Password** (8–64 characters with uppercase, lowercase and a number), then type the password again to confirm.",
          },
          {
            vi: "Đánh dấu ô đồng ý với Điều khoản sử dụng và Chính sách bảo vệ dữ liệu cá nhân, chờ ô xác minh chống bot hiện **Thành công!** rồi bấm **Đăng ký**.",
            en: "Tick the box to accept the Terms of Use and Privacy Policy, wait for the bot check to show **Success!**, then click **Sign up**.",
          },
        ],
        shot: {
          id: "create-account-2",
          alt: { vi: "Biểu mẫu đăng ký tài khoản", en: "The sign-up form" },
          callouts: [
            { region: "role", text: { vi: "Vai trò đang chọn; bấm Đổi vai trò để quay lại bước trước.", en: "The selected role; click Change role to go back." } },
            { region: "fullName", text: { vi: "Họ và tên hiển thị với giáo viên và bạn học.", en: "The name shown to instructors and classmates." } },
            { region: "email", text: { vi: "Email dùng để đăng nhập và nhận mã xác thực.", en: "Used to sign in and to receive the verification code." } },
            { region: "password", text: { vi: "Mật khẩu 8–64 ký tự, có chữ hoa, chữ thường và số.", en: "8–64 characters with uppercase, lowercase and a number." } },
            { region: "confirm", text: { vi: "Nhập lại đúng mật khẩu vừa đặt.", en: "Type the same password again." } },
            { region: "terms", text: { vi: "Bắt buộc đồng ý điều khoản trước khi đăng ký.", en: "You must accept the terms before signing up." } },
            { region: "submit", text: { vi: "Gửi thông tin và nhận mã xác thực qua email.", en: "Submit and receive a verification code by email." } },
            { region: "google", text: { vi: "Hoặc đăng ký nhanh bằng tài khoản Google, không cần mã xác thực.", en: "Or sign up with Google — no verification code needed." } },
          ],
        },
      },
      {
        title: { vi: "Nhập mã xác thực", en: "Enter the verification code" },
        body: [
          {
            vi: "EduHub gửi một **mã 6 chữ số** tới email bạn vừa nhập. Mở hộp thư (kiểm tra cả mục Thư rác), nhập mã vào màn hình xác thực rồi bấm xác nhận.",
            en: "EduHub sends a **6-digit code** to the email you entered. Open your inbox (check the spam folder too), type the code on the verification screen and confirm.",
          },
          {
            vi: "Mã có hiệu lực **5 phút** và được nhập sai tối đa 5 lần. Chưa nhận được mã thì bấm **Gửi lại mã** sau 60 giây.",
            en: "The code is valid for **5 minutes** and allows up to 5 wrong attempts. If it doesn't arrive, click **Resend code** after 60 seconds.",
          },
        ],
        warning: {
          vi: "Tài khoản chỉ được tạo sau khi nhập đúng mã. Nếu mã hết hạn, hãy yêu cầu mã mới thay vì đăng ký lại từ đầu.",
          en: "The account is only created once the correct code is entered. If the code expires, request a new one instead of starting over.",
        },
      },
    ],
    outcome: {
      vi: "Tài khoản được kích hoạt và bạn được đưa thẳng tới trang Tổng quan của vai trò đã chọn.",
      en: "Your account is activated and you land on the Overview page for your role.",
    },
    faqs: [
      {
        q: { vi: "Tôi không nhận được email chứa mã?", en: "I didn't receive the email with the code?" },
        a: {
          vi: "Kiểm tra mục Thư rác / Quảng cáo và chắc chắn email nhập đúng. Sau 60 giây bạn có thể bấm Gửi lại mã.",
          en: "Check your Spam/Promotions folder and make sure the email address is correct. After 60 seconds you can click Resend code.",
        },
      },
      {
        q: { vi: "Đăng ký bằng Google khác gì đăng ký bằng email?", en: "How is Google sign-up different?" },
        a: {
          vi: "Google đã xác minh email của bạn nên không cần mã. Sau này bạn có thể đặt thêm mật khẩu qua chức năng Quên mật khẩu để đăng nhập bằng email.",
          en: "Google has already verified your email, so no code is needed. You can later set a password via Forgot password to also sign in with email.",
        },
      },
    ],
    related: ["sign-in", "profile-settings"],
  },
  {
    slug: "sign-in",
    cluster: "getting-started",
    roles: ["teacher", "student"],
    icon: LogIn,
    title: { vi: "Đăng nhập", en: "Sign in" },
    summary: {
      vi: "Đăng nhập bằng email và mật khẩu hoặc tài khoản Google, chọn ghi nhớ đăng nhập trên máy cá nhân.",
      en: "Sign in with your email and password or your Google account, and stay signed in on your own device.",
    },
    location: { vi: "Trang chủ → Đăng nhập", en: "Home page → Sign in" },
    steps: [
      {
        title: { vi: "Nhập email và mật khẩu", en: "Enter your email and password" },
        body: [
          {
            vi: "Mở trang **Đăng nhập**, nhập email và mật khẩu đã đăng ký. Bấm biểu tượng con mắt để xem lại mật khẩu vừa gõ.",
            en: "Open the **Sign in** page and enter the email and password you registered with. Click the eye icon to check what you typed.",
          },
          {
            vi: "Giữ **Ghi nhớ đăng nhập** trên máy cá nhân để không phải đăng nhập lại trong 7 ngày. Trên máy dùng chung, hãy bỏ chọn: phiên sẽ kết thúc khi đóng trình duyệt.",
            en: "Keep **Keep me signed in** ticked on your own device to stay signed in for 7 days. On a shared computer, untick it so the session ends when the browser closes.",
          },
        ],
        shot: {
          id: "sign-in-1",
          alt: { vi: "Trang đăng nhập", en: "The sign-in page" },
          callouts: [
            { region: "email", text: { vi: "Email đã đăng ký.", en: "Your registered email." } },
            { region: "password", text: { vi: "Mật khẩu; biểu tượng con mắt để hiện/ẩn.", en: "Your password; the eye icon shows or hides it." } },
            { region: "remember", text: { vi: "Ghi nhớ đăng nhập trong 7 ngày (chỉ dùng trên máy cá nhân).", en: "Stay signed in for 7 days (personal devices only)." } },
            { region: "forgot", text: { vi: "Quên mật khẩu: đặt lại bằng mã gửi qua email.", en: "Forgot password: reset it with a code sent by email." } },
            { region: "submit", text: { vi: "Đăng nhập.", en: "Sign in." } },
            { region: "google", text: { vi: "Đăng nhập bằng tài khoản Google.", en: "Sign in with your Google account." } },
          ],
        },
      },
      {
        title: { vi: "Vào trang làm việc của bạn", en: "Go to your workspace" },
        body: [
          {
            vi: "Sau khi đăng nhập, hệ thống tự đưa bạn tới trang **Tổng quan** theo vai trò: giáo viên thấy bài cần chấm, học viên thấy việc cần làm.",
            en: "After signing in you are taken to the **Overview** page for your role: instructors see work to grade, students see their to-do list.",
          },
        ],
      },
    ],
    faqs: [
      {
        q: { vi: "Tài khoản bị tạm khóa sau nhiều lần nhập sai?", en: "My account was locked after several wrong attempts?" },
        a: {
          vi: "Sau 10 lần nhập sai liên tiếp, đăng nhập bị tạm khóa 15 phút; nếu tiếp tục sai, thời gian khóa tăng dần (tối đa 24 giờ). Hãy chờ hết thời gian hoặc dùng Quên mật khẩu.",
          en: "After 10 wrong attempts in a row, sign-in is paused for 15 minutes; further failures lengthen the pause (up to 24 hours). Wait it out or use Forgot password.",
        },
      },
      {
        q: { vi: "Tài khoản báo đã bị khóa?", en: "It says my account is locked?" },
        a: {
          vi: "Quản trị viên đã khóa tài khoản của bạn; lý do khóa được hiển thị khi đăng nhập. Hãy liên hệ quản trị viên của đơn vị để được mở khóa.",
          en: "An administrator has locked your account; the reason is shown when you sign in. Contact your administrator to have it unlocked.",
        },
      },
    ],
    related: ["reset-password", "create-account"],
  },
  {
    slug: "reset-password",
    cluster: "getting-started",
    roles: ["teacher", "student"],
    icon: KeyRound,
    title: { vi: "Quên mật khẩu", en: "Reset a forgotten password" },
    summary: {
      vi: "Đặt mật khẩu mới bằng mã xác thực gửi qua email khi bạn không nhớ mật khẩu.",
      en: "Set a new password with a verification code sent to your email when you can't remember it.",
    },
    location: { vi: "Đăng nhập → Quên mật khẩu?", en: "Sign in → Forgot password?" },
    steps: [
      {
        title: { vi: "Yêu cầu mã xác thực", en: "Request a verification code" },
        body: [
          {
            vi: "Trên trang Đăng nhập, bấm **Quên mật khẩu?**. Nhập email tài khoản, chờ ô xác minh hiện **Thành công!** rồi bấm **Gửi mã**.",
            en: "On the Sign in page, click **Forgot password?**. Enter your account email, wait for the check to show **Success!**, then click **Send code**.",
          },
        ],
        shot: {
          id: "reset-password-1",
          alt: { vi: "Trang quên mật khẩu", en: "The forgot password page" },
          callouts: [
            { region: "email", text: { vi: "Email của tài khoản cần đặt lại mật khẩu.", en: "The email of the account to reset." } },
            { region: "submit", text: { vi: "Gửi mã 6 chữ số tới email.", en: "Send a 6-digit code to that email." } },
            { region: "back", text: { vi: "Quay lại trang đăng nhập.", en: "Back to sign in." } },
          ],
        },
        tip: {
          vi: "Tài khoản tạo bằng Google cũng dùng được chức năng này để đặt mật khẩu, sau đó đăng nhập được bằng cả email lẫn Google.",
          en: "Accounts created with Google can use this to set a password too, then sign in with either email or Google.",
        },
      },
      {
        title: { vi: "Đặt mật khẩu mới", en: "Set a new password" },
        body: [
          {
            vi: "Nhập **mã 6 chữ số** trong email (hiệu lực 5 phút), sau đó nhập **Mật khẩu mới** và **Nhập lại mật khẩu mới**, rồi bấm **Đặt lại mật khẩu**.",
            en: "Enter the **6-digit code** from the email (valid for 5 minutes), then your **New password** and **Confirm new password**, and click **Reset password**.",
          },
          {
            vi: "Mật khẩu mới cần 8–64 ký tự, gồm chữ hoa, chữ thường và số. Chưa nhận được mã thì bấm **Gửi lại mã**; nhập nhầm email thì bấm **Đổi email**.",
            en: "The new password needs 8–64 characters with uppercase, lowercase and a number. No code yet? Click **Resend code**; wrong email? Click **Change email**.",
          },
        ],
      },
    ],
    outcome: {
      vi: "Màn hình báo đã đặt lại mật khẩu. Bấm Đăng nhập ngay và dùng mật khẩu mới; EduHub cũng gửi email thông báo mật khẩu vừa thay đổi.",
      en: "A confirmation screen appears. Click Sign in now and use the new password; EduHub also emails you that the password was changed.",
    },
    related: ["sign-in", "profile-settings"],
  },
  {
    slug: "profile-settings",
    cluster: "getting-started",
    roles: ["teacher", "student"],
    icon: UserCog,
    title: { vi: "Hồ sơ cá nhân, mật khẩu và ngôn ngữ", en: "Profile, password and language" },
    summary: {
      vi: "Cập nhật họ tên, ảnh đại diện, đổi mật khẩu và chuyển giao diện giữa tiếng Việt và tiếng Anh.",
      en: "Update your name and photo, change your password and switch the interface between Vietnamese and English.",
    },
    location: { vi: "Thanh bên trái → Hồ sơ cá nhân", en: "Left sidebar → Profile" },
    prerequisites: [{ vi: "Đã đăng nhập.", en: "You are signed in." }],
    steps: [
      {
        title: { vi: "Cập nhật thông tin và ảnh đại diện", en: "Update your details and photo" },
        body: [
          {
            vi: "Bấm **Hồ sơ cá nhân** ở thanh bên trái. Ở thẻ **Thông tin cá nhân**, sửa **Họ và tên** rồi bấm **Lưu thay đổi**. Email đăng nhập, vai trò và trạng thái chỉ để xem.",
            en: "Click **Profile** in the left sidebar. On the **Personal details** tab, edit your **Full name** and click **Save changes**. Sign-in email, role and status are read-only.",
          },
          {
            vi: "Bấm biểu tượng máy ảnh trên ảnh đại diện để chọn ảnh mới (JPG, PNG hoặc WEBP, tối đa 2 MB). Ảnh được lưu ngay khi chọn.",
            en: "Click the camera icon on your avatar to choose a new photo (JPG, PNG or WEBP, up to 2 MB). It is saved as soon as you pick it.",
          },
        ],
        shot: {
          id: "profile-settings-1",
          alt: { vi: "Trang hồ sơ cá nhân", en: "The profile page" },
          callouts: [
            { region: "menu", text: { vi: "Mở trang Hồ sơ cá nhân.", en: "Open the Profile page." } },
            { region: "avatar", text: { vi: "Đổi ảnh đại diện (lưu ngay).", en: "Change your photo (saved immediately)." } },
            { region: "edit", text: { vi: "Chuyển nhanh tới biểu mẫu chỉnh sửa.", en: "Jump to the edit form." } },
            { region: "tabs", text: { vi: "Chuyển giữa Thông tin cá nhân và Đổi mật khẩu.", en: "Switch between Personal details and Change password." } },
            { region: "fullName", text: { vi: "Họ và tên hiển thị trong các khóa học.", en: "The name shown in your courses." } },
            { region: "save", text: { vi: "Lưu thay đổi (chỉ bật khi đã sửa).", en: "Save changes (enabled once you edit)." } },
          ],
        },
      },
      {
        title: { vi: "Đổi mật khẩu", en: "Change your password" },
        body: [
          {
            vi: "Chọn thẻ **Đổi mật khẩu**, nhập **Mật khẩu hiện tại**, **Mật khẩu mới** và **Nhập lại mật khẩu mới**, rồi bấm **Đổi mật khẩu**. Thanh **Độ mạnh** cho biết mật khẩu mới đã đủ an toàn chưa.",
            en: "Open the **Change password** tab, enter your **Current password**, **New password** and **Confirm new password**, then click **Change password**. The **Strength** bar shows how safe the new password is.",
          },
        ],
        shot: {
          id: "profile-settings-2",
          alt: { vi: "Thẻ đổi mật khẩu", en: "The change password tab" },
          callouts: [
            { region: "current", text: { vi: "Mật khẩu đang dùng.", en: "Your current password." } },
            { region: "next", text: { vi: "Mật khẩu mới: 8–64 ký tự, có chữ hoa, chữ thường và số, khác mật khẩu cũ.", en: "New password: 8–64 characters with uppercase, lowercase and a number, different from the old one." } },
            { region: "confirm", text: { vi: "Nhập lại mật khẩu mới.", en: "Type the new password again." } },
            { region: "save", text: { vi: "Lưu mật khẩu mới.", en: "Save the new password." } },
          ],
        },
        warning: {
          vi: "Sau khi đổi mật khẩu, EduHub gửi email thông báo. Nếu bạn không thực hiện thay đổi này, hãy đặt lại mật khẩu ngay và báo quản trị viên.",
          en: "After a password change EduHub sends you an email. If you didn't make the change, reset your password at once and tell your administrator.",
        },
      },
      {
        title: { vi: "Đổi ngôn ngữ và mở menu tài khoản", en: "Switch language and open the account menu" },
        body: [
          {
            vi: "Bấm **VI** hoặc **EN** trên thanh trên cùng để chuyển toàn bộ giao diện sang tiếng Việt hoặc tiếng Anh; lựa chọn được ghi nhớ cho các lần sau.",
            en: "Click **VI** or **EN** in the top bar to switch the whole interface to Vietnamese or English; your choice is remembered.",
          },
          {
            vi: "Bấm vào tên của bạn ở góc phải để mở menu tài khoản: vào Hồ sơ cá nhân hoặc **Đăng xuất**.",
            en: "Click your name on the right to open the account menu: go to your Profile or **Sign out**.",
          },
        ],
        shot: {
          id: "profile-settings-3",
          alt: { vi: "Thanh trên cùng với nút đổi ngôn ngữ", en: "The top bar with the language switch" },
          callouts: [
            { region: "language", text: { vi: "Chuyển ngôn ngữ giao diện VI / EN.", en: "Switch the interface language VI / EN." } },
            { region: "bell", text: { vi: "Thông báo mới (số trên chuông là số chưa đọc).", en: "New notifications (the badge counts unread ones)." } },
            { region: "account", text: { vi: "Menu tài khoản: hồ sơ, đăng xuất.", en: "Account menu: profile, sign out." } },
          ],
        },
      },
    ],
    related: ["reset-password", "sign-in"],
  },
];
