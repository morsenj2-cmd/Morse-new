import { useQuery } from "@tanstack/react-query";

export type Notification = {
  id: string;
  type: string;
  isRead: boolean;
  createdAt: string;
  title?: string;
  body?: string;
};

export function useNotifications() {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const res = await fetch("/api/notifications", {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error("Failed to fetch notifications");
      }

      return res.json() as Promise<Notification[]>;
    },
    staleTime: 30000,
    refetchOnWindowFocus: true,
  });
}


export function getNotificationMessage(notification: Notification): string {
  if (notification.title || notification.body) {
    return [notification.title, notification.body].filter(Boolean).join(" — ");
  }

  switch (notification.type) {
    case "signal_alert":
      return "New signal matches your interests.";
    case "message":
      return "You have a new direct update.";
    case "follow_request":
      return "You have a new connection request.";
    case "comment":
      return "New response on your update.";
    case "like":
      return "Your update received new endorsement.";
    default:
      return "You have a new update.";
  }
}
