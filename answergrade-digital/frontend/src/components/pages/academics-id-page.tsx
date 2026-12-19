"use client";
import { useParams } from "next/navigation";
import { AcademicStructure } from "@/components/academic-structure";
export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <AcademicStructure key={id} id={id} />;
}
