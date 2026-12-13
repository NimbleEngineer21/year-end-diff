"use strict";

// Static link art is selected by the verified finale, never by user input.
const storyPreviews = {
  "The Speedrunner": ["speedrunner", "Blink and you’ll miss the merge."],
  "The Comeback Kid": ["comeback", "The dependencies missed you."],
  "The Regular": ["regular", "Every month had a pull request."],
  "On a Roll": ["streak", "One day turned into a streak."],
  "The Serial Opener": ["burst", "The new PR button had a busy day."],
  "The Frequent Flyer": ["flyer", "These diffs could use a passport."],
  "The Resident": ["resident", "One repo felt like home."],
  "The Weekend Edition": ["weekend", "A few diffs made the weekend shift."],
  "The Century Club": ["century", "Triple digits in pull requests."]
};
for (const month of ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"]) {
  storyPreviews["The " + month + " Rush"] = [month.toLowerCase(), "One month took over the calendar."];
}
