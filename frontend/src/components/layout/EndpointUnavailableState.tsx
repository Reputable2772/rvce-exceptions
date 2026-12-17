import { AlertCircle, RefreshCw, ServerOff } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EndpointUnavailableStateProps {
  endpoint: string;
  title: string;
  description: string;
  isUnavailable: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function EndpointUnavailableState({
  endpoint,
  title,
  description,
  isUnavailable,
  errorMessage,
  onRetry,
  isRetrying = false,
}: EndpointUnavailableStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE4EE] bg-[#F4F7FB]/80 px-5 py-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE4EE] bg-white shadow-2xs">
        {isUnavailable ? (
          <ServerOff className="h-4 w-4 text-[#8290A3]" aria-hidden="true" />
        ) : (
          <AlertCircle className="h-4 w-4 text-[#E45B6B]" aria-hidden="true" />
        )}
      </div>
      <p className="mt-3 text-xs font-semibold text-[#172338]">{title}</p>
      <p className="mt-1 max-w-md text-[11px] leading-relaxed text-[#52627A]">
        {isUnavailable ? description : errorMessage ?? description}
      </p>
      <p className="mt-2 rounded bg-[#E8EEF6] px-2 py-0.5 font-mono text-[10px] text-[#52627A]">
        {endpoint}
      </p>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3.5"
          onClick={onRetry}
          isLoading={isRetrying}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}
