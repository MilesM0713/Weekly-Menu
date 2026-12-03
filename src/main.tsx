import { UpdateNotice } from "./components/UpdateNotice";
import { Component, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  CalendarDays,
  BookOpen,
  ChartNoAxesCombined,
  Settings as Cog,
  ChefHat,
  HardDrive,
  House,
  ChevronRight,
  Plus,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";
import { useData } from "./hooks/useData";
import { Planner } from "./pages/Planner";
import { RecipeEditor, Recipes } from "./pages/Recipes";
import { Records } from "./pages/Records";
import { Settings } from "./pages/Settings";
import type { Run } from "./components/ui";
import "./styles.css";
import { initializeAccount, account } from "./cloud/client";
import { start } from "./cloud/sync";
import { SyncBadge } from "./components/CloudSettings";
import { PantryPage } from "./pantry/PantryPage";
import { CookingPrompt } from "./pantry/Cooking";
import { Carrot } from "lucide-react";
const nav = [
  { id: "plan", title: "每周计划", icon: CalendarDays, page: Planner },
  { id: "recipes", title: "菜谱库", icon: BookOpen, page: Recipes },
  { id: "pantry", title: "食材库", icon: Carrot, page: PantryPage },
  {
    id: "records",
    title: "制作记录与统计",
    icon: ChartNoAxesCombined,
    page: Records,
  },
  { id: "settings", title: "系统设置", icon: Cog, page: Settings },
];
function route() {
  return (
    nav.find((v) => v.id === location.hash.slice(2).split("?")[0]) ?? nav[0]
  );
}
function App() {
  const data = useData(),
    [current, setCurrent] = useState(route),
    [editor, setEditor] = useState(false),
    [notice, setNotice] = useState<{ text: string; error: boolean }>();
  useEffect(() => {
    const fn = () => {
      setCurrent(route());
      setEditor(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), 4200);
    return () => clearTimeout(t);
  }, [notice]);
  const theme = data?.settings[0]?.value;
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "深色" ||
          ((theme ?? "跟随系统") === "跟随系统" && media.matches),
      );
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  const run: Run = async (fn, message) => {
    try {
      await fn();
      setNotice({ text: message, error: false });
      return true;
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      const text = /[\u3400-\u9fff]/.test(raw)
        ? raw
        : e instanceof Error && e.name === "ConstraintError"
          ? "名称或记录已存在"
          : e instanceof SyntaxError
            ? "文件不是有效的 JSON"
            : "操作失败，请检查文件内容或浏览器存储空间";
      setNotice({ text, error: true });
      return false;
    }
  };
  const Page = current.page;
  return (
    <>
      <aside>
        <div className="brand">
          <div className="brand-icon">
            <ChefHat />
          </div>
          <div>
            <b>一周菜谱</b>
            <small>Weekly Menu</small>
          </div>
        </div>
        <nav>
          {nav.map(({ id, title, icon: Icon }) => (
            <a
              href={"#/" + id}
              key={id}
              className={id === current.id ? "active" : ""}
              aria-current={id === current.id ? "page" : undefined}
            >
              <Icon />
              <span>{title}</span>
            </a>
          ))}
        </nav>
        <div className="local-info">
          <HardDrive />
          <div>
            <b>本地存储</b>
            <small>{account ? "账号专属空间" : "数据保存在此浏览器"}</small>
          </div>
        </div>
      </aside>
      <main>
        <div className="topbar">
          <div>
            <House size={15} />
            <span>我的厨房</span>
            <ChevronRight size={13} />
            <b>{current.title}</b>
            <SyncBadge />
            <UpdateNotice />
          </div>
          <button className="primary" onClick={() => setEditor(true)}>
            <Plus />
            新建菜谱
          </button>
        </div>
        <div className="content">
          {data ? (
            <Page data={data} run={run} />
          ) : (
            <p role="status">正在读取本地数据…</p>
          )}
        </div>
      </main>
      {data && <CookingPrompt data={data} />}
      {editor && data && (
        <RecipeEditor data={data} run={run} close={() => setEditor(false)} />
      )}{" "}
      {notice && (
        <div
          className={"toast " + (notice.error ? "error" : "")}
          role="status"
          popover="manual"
          ref={(el) => {
            if (el && !el.matches(":popover-open")) el.showPopover();
          }}
        >
          {notice.error ? <CircleAlert /> : <CheckCircle2 />}
          {notice.text}
        </div>
      )}
    </>
  );
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <section className="panel">
        <h2>无法读取本地数据</h2>
        <p>请检查浏览器是否允许此站点使用 IndexedDB，再重新加载。</p>
        <button onClick={() => location.reload()}>重新加载</button>
      </section>
    ) : (
      this.props.children
    );
  }
}
initializeAccount()
  .then(() => {
    start();
    createRoot(document.getElementById("root")!).render(
      <Boundary>
        <App />
      </Boundary>,
    );
  })
  .catch(() => {
    document.getElementById("root")!.textContent =
      "无法打开本地账号空间，请刷新后重试。";
  });
