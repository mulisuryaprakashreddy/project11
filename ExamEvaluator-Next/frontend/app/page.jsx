"use client";
import { useEffect } from "react";
import LoginView from "./LoginView";
import SetupView from "./SetupView";
import HomeView from "./HomeView";
import PreviewView from "./PreviewView";
import RosterView from "./RosterView";
import StudentDialogView from "./StudentDialogView";
import ResultsView from "./ResultsView";
import StudentReportView from "./StudentReportView";
import WorkView from "./WorkView";
import AdviceView from "./AdviceView";
import EditView from "./EditView";
import MetadataView from "./MetadataView";

export default function Paperbench() {
  useEffect(() => {
    import("./interactions");
  }, []);
  return (
    <>
      <LoginView />
      <SetupView />
      <HomeView />
      <PreviewView />
      <RosterView />
      <StudentDialogView />
      <ResultsView />
      <StudentReportView />
      <WorkView />
      <AdviceView />
      <EditView />
      <MetadataView />
    </>
  );
}
