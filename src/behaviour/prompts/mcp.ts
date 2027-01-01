/**
 * The texts that an outside assistant reads when it uses Edos through MCP (src/mcp/): the
 * instructions of the server, the description of each tool, and the description of each input.
 * Edos does not control this model. The texts tell it what each tool does, what costs credits,
 * and which words the app uses, so that it can talk to the person in the words of the app.
 *
 * History: added on 2027-01-01, when Edos got its MCP server, so that a person can use Edos
 * from an assistant such as Claude and does not have to open the website.
 */

/** The instructions of the server. An MCP client gives them to its model once for each connection. */
export const MCP_SERVER_INSTRUCTIONS = `Edos turns talks into carousels for social media.

The usual flow:
1. add_talk: give Edos a YouTube link or the text of a talk. Edos finds the ideas in it.
2. get_talk: read the ideas. Use edit_idea or rewrite_idea to change an idea, and skip_idea to drop one.
3. approve_idea: Edos makes the carousels of the idea, in the styles of its talk.
4. get_carousel: follow the carousel while Edos makes it, and read the text of its slides. show_slides shows the images.
5. mark_posted: after the person posts a carousel.
make_carousel makes a carousel from any text, with no talk. get_board shows where everything is.

Words of the app: a style is the design of a carousel. A format is the shape of its writing. A version is one carousel in one style.

Some tools use credits: add_talk, rewrite_idea, approve_idea, make_carousel and redo_version. get_account shows the balance and the price of each action. If the person did not ask for an action that uses credits, ask before you start it.

Each answer has links to the same items in the Edos app. Give the link when the person must download or post a carousel.`;

/** The title and the description of each tool. The keys are the names of the tools. */
export const MCP_TOOL_TEXTS = {
  get_account: {
    title: "Account and credits",
    description: "The plan and the credit balance of the Edos account, and the price of each action in credits.",
  },
  list_styles: {
    title: "Styles",
    description:
      "The styles of the account. A style is the design of a carousel: its layout, fonts and colours. Each style has its price in credits for one carousel and its number of slides. Use the ids in add_talk, approve_idea, edit_idea and make_carousel.",
  },
  list_formats: {
    title: "Formats",
    description:
      "The formats of the account. A format is the shape of the writing of a carousel, for example a list or a story. Use a key in edit_idea or make_carousel. With no format, Edos chooses one for each carousel.",
  },
  add_talk: {
    title: "Add a talk",
    description:
      "Gives Edos a talk: a YouTube link, or the text of a talk or a transcript. Edos finds the ideas in it, and each idea can become a carousel. This uses credits, and it can take one or two minutes. The answer has the ideas, as get_talk gives them.",
  },
  list_talks: {
    title: "Talks",
    description: "The talks of the account, newest first, with the number of ideas that wait for review.",
  },
  get_talk: {
    title: "Talk and its ideas",
    description:
      "One talk with its ideas. Each idea has its id, title, main point, text, format, status and carousel. The status is to_review, approved (Edos makes or made its carousel) or skipped.",
  },
  edit_idea: {
    title: "Edit an idea",
    description:
      "Changes an idea that waits for review: its title, main point, text, format or styles. Only the inputs that you send change. This uses no credits.",
  },
  rewrite_idea: {
    title: "Rewrite an idea",
    description:
      "Asks Edos to rewrite an idea that waits for review, as a note says, for example \"make the title shorter\" or \"start where the story starts\". Edos can also change the part of the talk that the idea uses. This uses credits.",
  },
  skip_idea: {
    title: "Skip or restore an idea",
    description: "Skips an idea that waits for review, or brings a skipped idea back for review.",
  },
  approve_idea: {
    title: "Approve an idea",
    description:
      "Approves an idea that waits for review. Edos then makes its carousel in each style of the idea, with the number of versions of its talk. This uses credits. Edos needs a few minutes: follow the carousel with get_carousel.",
  },
  make_carousel: {
    title: "Make a carousel from text",
    description:
      "Makes a carousel from any text, with no talk: a post, notes or an idea of the person. This uses credits. Edos needs a few minutes: follow the carousel with get_carousel.",
  },
  get_board: {
    title: "Board",
    description:
      "The board of the account, in four columns: talks with ideas to review, carousels that Edos is making, carousels that are ready to post, and posted carousels. Each column shows its newest items and its total.",
  },
  get_carousel: {
    title: "Carousel",
    description:
      "One carousel: its status, and the versions of each style with the text of each slide. Use the version ids in show_slides, edit_slide and redo_version.",
  },
  show_slides: {
    title: "Show slides",
    description: "The slide images of one version of a carousel.",
  },
  mark_posted: {
    title: "Mark as posted",
    description: "Marks a carousel as posted, or moves it back to \"Ready to post\". Only a carousel with a ready version can be posted.",
  },
  edit_slide: {
    title: "Edit the text of a slide",
    description:
      "Changes the text of one slide of a ready version, and Edos draws the slide again. Use the text box names that get_carousel gives for the slide. This uses no credits.",
  },
  redo_version: {
    title: "Make a version again",
    description: "Makes one version of a carousel again: Edos writes new words for all its slides. This uses credits.",
  },
} as const;

/** The description of each input. One name has one meaning in every tool. */
export const MCP_INPUT_TEXTS = {
  talk_id: "The id of a talk, from add_talk, list_talks or get_board.",
  idea_id: "The id of an idea, from get_talk.",
  carousel_id: "The id of a carousel, from approve_idea, make_carousel, get_talk or get_board.",
  version_id: "The id of a version, from get_carousel.",
  youtube_url: "A link to a YouTube video with captions. Send this or text.",
  talk_text: "The text of a talk or a transcript. Lines with times such as [12:30] keep their times. Send this or youtube_url.",
  carousel_text: "The text for the carousel.",
  title: "A short title.",
  style_ids: "The ids of the styles, from list_styles. Edos makes one carousel in each style.",
  idea_style_ids: "The ids of the styles for this idea only, from list_styles. An empty list gives the idea the styles of its talk again.",
  approve_style_ids: "Optional: the ids of the styles for this idea only, from list_styles. With none, the idea uses the styles of its talk.",
  versions: "How many versions of each style to make, from 1. Each version costs credits.",
  feel: "Optional: one line about how the carousels must feel, for example \"calm and hopeful\".",
  main_point: "The main point of the idea, in one sentence.",
  idea_text: "The text of the talk that the carousel uses.",
  format: "The key of a format, from list_formats. An empty text lets Edos choose.",
  note: "What to change, in plain words.",
  skip: "True skips the idea. False brings it back for review.",
  posted: "True marks the carousel as posted. False moves it back to \"Ready to post\".",
  slide: "The number of the slide, from 1.",
  slide_texts: "The new text of each text box that changes, by the name of the box, as get_carousel gives it.",
} as const;
