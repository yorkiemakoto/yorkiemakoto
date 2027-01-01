///|
test "only expose the public routes" {
  assert_eq(route("POST", "/api/chat/stream"), "chat")
  assert_eq(route("GET", "/api/speech"), "")
  assert_eq(route("POST", "/api/config"), "")
}

///|
test "reserve full output and list-price speech before a call" {
  assert_eq(reserve(true, 100, 0), 30000)
  assert_eq(reserve(false, 1000, 384), 6096)
}

///|
test "use current topic first and keep unrelated facts out of the prompt" {
  let p : Profile = {
    soul: "身份",
    voice: "口吻",
    life: "经历",
    facts: [
      { tags: "echo", text: "数字分身", },
      { tags: "moonbit", text: "技术", },
      { tags: "game", text: "无关", },
    ],
  }
  let message = prompt(p, "MoonBit", "echo")
  assert_true(message.contains("技术\n数字分身"))
  assert_false(message.contains("无关"))
  assert_eq(reply(p, "ECHO"), "数字分身")
}
