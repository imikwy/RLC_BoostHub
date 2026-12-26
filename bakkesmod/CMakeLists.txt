# BoostHub's BakkesMod plugin (RLCareerCore.dll) and its self test.
#
#   scripts\build-bakkesmod.cmd        finds Visual Studio, builds, runs the self test, copies the DLL
#
# The BakkesMod SDK comes from your BakkesMod install (or -DBAKKESMOD_SDK=<dir>). ImGui is taken from the
# SDK's imgui_bm.zip (MIT) and unpacked into third_party\ at configure time; nothing is downloaded.
cmake_minimum_required(VERSION 3.20)
project(RLCareerCore LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "Build for x64 (Rocket League and BakkesMod are 64-bit).")
endif()

set(BAKKESMOD_SDK "$ENV{APPDATA}/bakkesmod/bakkesmod/bakkesmodsdk" CACHE PATH "BakkesMod SDK folder (include/, lib/, imgui_bm.zip)")
file(TO_CMAKE_PATH "${BAKKESMOD_SDK}" BAKKESMOD_SDK)

if(MSVC)
  add_compile_options(/utf-8 /W3 /permissive- /EHsc /MP)
  # __FILE__ (BakkesMod's plugin macro puts it into the DLL) without the build machine's folders: no user name in
  # a published DLL. /d1trimfile cuts the given prefix off every source path.
  file(TO_NATIVE_PATH "${CMAKE_CURRENT_SOURCE_DIR}/" RLCC_SRC_PREFIX)
  add_compile_options("/d1trimfile:${RLCC_SRC_PREFIX}")
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS NOMINMAX WIN32_LEAN_AND_MEAN)
endif()

# ---------------------------------------------------------------- the parts without the game (tested on their own)
add_library(rlcc_core STATIC
  src/json.cpp
  src/loadout_code.cpp
  src/preset.cpp
  src/util.cpp
  src/protocol.cpp
  src/catalog.cpp
  src/stage.cpp src/scene.cpp
  src/forfeit.cpp
  src/kickoff.cpp
  src/binds.cpp
  src/notices.cpp
  src/board.cpp
  src/stream.cpp
  src/caster.cpp
  src/match_length.cpp
  src/coop.cpp
  src/botnames.cpp
  src/report.cpp
  src/next_match.cpp
  src/keys.cpp
  src/uobj.cpp
  src/ingame_page.cpp
  src/depth_fit.cpp
  src/gamemenu.cpp
  src/titlefx.cpp)
target_include_directories(rlcc_core PUBLIC src)

add_executable(rlcc_selftest test/selftest.cpp src/freeze.cpp)
target_link_libraries(rlcc_selftest PRIVATE rlcc_core)

# ---------------------------------------------------------------- the plugin
option(RLCC_PLUGIN "Build the BakkesMod plugin (needs the BakkesMod SDK)" ON)
if(RLCC_PLUGIN)
  if(NOT EXISTS "${BAKKESMOD_SDK}/include/bakkesmod/plugin/bakkesmodplugin.h")
    message(FATAL_ERROR "BakkesMod SDK not found in ${BAKKESMOD_SDK}. Install BakkesMod or pass -DBAKKESMOD_SDK=<folder>.")
  endif()

  set(IMGUI_DIR "${CMAKE_CURRENT_SOURCE_DIR}/third_party/imgui")
  if(NOT EXISTS "${IMGUI_DIR}/imgui.cpp")
    message(STATUS "Unpacking ImGui from ${BAKKESMOD_SDK}/imgui_bm.zip")
    file(ARCHIVE_EXTRACT INPUT "${BAKKESMOD_SDK}/imgui_bm.zip" DESTINATION "${CMAKE_CURRENT_SOURCE_DIR}/third_party")
  endif()

  add_library(RLCareerCore SHARED
    src/plugin.cpp
    src/freeze.cpp
    src/dump.cpp
    src/live.cpp
    src/pictures_game.cpp
    src/showroom.cpp
    src/showroom_ui.cpp
    src/forfeit_game.cpp
    src/kickoff_game.cpp
    src/binds_game.cpp
    src/notices_game.cpp
    src/board_game.cpp
    src/stream_game.cpp
    src/caster_game.cpp
    src/ingame.cpp
    src/pads.cpp
    src/still.cpp
    src/depth.cpp
    src/ingame_game.cpp
    src/matchlen_game.cpp
    src/botchat_game.cpp
    src/report_game.cpp
    src/nextmatch_game.cpp
    src/gamemenu_game.cpp
    src/gamemenu_ui.cpp
    src/gamemenu_draw.cpp
    src/titlefx_game.cpp
    src/teamnames_game.cpp
    src/botnames_game.cpp
    src/hubplugin_game.cpp
    src/coop_game.cpp
    src/training_game.cpp
    src/editor_state.cpp
    src/editor.cpp
    ${IMGUI_DIR}/imgui.cpp
    ${IMGUI_DIR}/imgui_draw.cpp
    ${IMGUI_DIR}/imgui_widgets.cpp)
  target_include_directories(RLCareerCore PRIVATE src "${IMGUI_DIR}" "${BAKKESMOD_SDK}/include")
  target_link_libraries(RLCareerCore PRIVATE rlcc_core "${BAKKESMOD_SDK}/lib/pluginsdk.lib" Xinput d3d11)
  set_target_properties(RLCareerCore PROPERTIES OUTPUT_NAME "RLCareerCore")
  # symbols to read a user's freeze.dmp with (build\RLCareerCore.pdb, kept with the release, never shipped); the DLL
  # names the file without its folder
  target_compile_options(RLCareerCore PRIVATE /Zi)
  target_link_options(RLCareerCore PRIVATE /DEBUG /OPT:REF /OPT:ICF /PDBALTPATH:RLCareerCore.pdb)
  # the in-game menu without the game: pictures of gamemenu::draw (tools/menu_preview.cpp)
  add_executable(rlcc_menu_preview tools/menu_preview.cpp src/gamemenu_draw.cpp
    ${IMGUI_DIR}/imgui.cpp ${IMGUI_DIR}/imgui_draw.cpp ${IMGUI_DIR}/imgui_widgets.cpp ${IMGUI_DIR}/imgui_impl_dx11.cpp)
  target_include_directories(rlcc_menu_preview PRIVATE src "${IMGUI_DIR}")
  target_link_libraries(rlcc_menu_preview PRIVATE rlcc_core d3d11 d3dcompiler windowscodecs ole32)
  set_source_files_properties(${IMGUI_DIR}/imgui_impl_dx11.cpp PROPERTIES COMPILE_OPTIONS "/W0")
  # ImGui's own warnings are not ours to fix
  set_source_files_properties(${IMGUI_DIR}/imgui.cpp ${IMGUI_DIR}/imgui_draw.cpp ${IMGUI_DIR}/imgui_widgets.cpp PROPERTIES COMPILE_OPTIONS "/W0")
endif()
