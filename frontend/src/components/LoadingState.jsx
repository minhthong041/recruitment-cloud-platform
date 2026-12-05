import { Center, Loader } from "@mantine/core";

export function LoadingState() {
  return (
    <Center py="xl">
      <Loader aria-label="Đang tải" />
    </Center>
  );
}
