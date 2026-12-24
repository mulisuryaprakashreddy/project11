import "./style.css";
import "./dark.css";
export const metadata = {
  title: "Paperbench | Teacher workspace",
  icons: { icon: "data:," },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
import "./accounts.css";
