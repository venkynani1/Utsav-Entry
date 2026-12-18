import GateScreen from '@/components/GateScreen';

/** Scan-only gate for every volunteer. Manual entry by Emp ID is on /gate-manual. */
export default function GatePage() {
  return <GateScreen manualGate={false} />;
}
