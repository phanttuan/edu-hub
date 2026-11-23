"use client";

import { useParams } from 'next/navigation';
import TeachingPlanView from '@/app/components/course-view/TeachingPlanView';

export default function TeachingPlanPage() {
  const { id } = useParams<{ id: string }>();
  return <TeachingPlanView key={id} courseId={id} />;
}
