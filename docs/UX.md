# How the app is used

**Who:** a marketing manager with an export from a CRM, shop or analytics tool, and no data team.
**Task:** "Which channels led to our sales, and can I trust that picture?"

The app is a dashboard in the style of small web analytics tools: one row of controls, one panel with key figures and a chart, and lists below it that filter everything. It opens with example data, so the first screen is already the working tool.

## Steps

1. **Look.** Key figures, a chart for the chosen figure, channels, paths and sales.
2. **Narrow down.** Click a channel or a path, choose dates, or click a week in the chart. Every figure is calculated again.
3. **Change the method.** The thin line under every channel shows how far its share moves between the methods.
4. **Look closer.** A drawer for one channel or one sale. A full table for every list.
5. **Use your own file.** Open a CSV, match the columns if needed, and the dashboard shows it.
6. **Take it away.** Ask a question, copy a summary, download a CSV or an image.

## What sits where

| Part | Size and place |
|---|---|
| Page | Content 1088 px wide, centred, 24 px side margin. The ground is one step darker than the panels |
| Top bar | 56 px. Name, pages, light or dark, help menu |
| Controls | 48 px, stays at the top while scrolling. Left: data set with menu, number of sales, things to check. Right: filter, dates, method, more, Open CSV. With a filter, its chip takes the place of the number of sales |
| Figures | Tiles in one row, 8 px padding, label 12 px, value 20 px. The chosen tile has a grey ground. Hairlines between tiles |
| Chart | 360 px high. 2 px line with a soft fill, hairline grid, labels 12 px. Interval menu and table switch at the top right |
| Lists | Two columns with a 20 px gap. Tabs 46 px with a 2 px line under the open one. Rows 32 px with a 4 px gap, 14 px text, a tinted bar behind the name, figures on the right |
| Full table | Dialog 1040 px wide, 48 px from the top, rows 36 px, search and sorting |
| Drawer | 440 px at the right |
| Corners | Panels, buttons and fields 6 px, menus 8 px, dialogs 10 px, bars 4 px |

Type is Inter. There is one neutral scale and one accent, indigo. Panels have a faint shadow in light and none in dark.

## States

| State | What the person sees |
|---|---|
| Opening | Grey shapes of the panels, then the example data |
| Hover | A row gets a grey ground and a stronger bar, and its details button appears. The chart shows a line, a dot and the exact value |
| Chosen | Grey tile, 2 px line under a tab, check mark in a menu |
| Calculating | The old figures stay, slightly faded |
| Filter | Chip "Channel is Email" with a switch to "is not" and a remove button. A note says that such a filter favours the channel it keeps |
| Nothing matches | One sentence and "Show everything again" |
| No dates in the file | The chart starts with the channel bars. The figures over time are switched off and say why |
| No amounts | Sales are counted instead of money |
| Part of a week or month | That part of the line is dashed |
| Opening a file | Real steps with row counts, and Stop. The old data stays behind the dialog |
| Match the columns | Our reading of the first rows, and marks on anything we are unsure about |
| File problem | Grouped by kind, with row numbers, an example and a fix. Rows can be left out, and the result says so |
| Wrong file | Excel, PDF, empty or too large: what to do instead |
| Asking | Steps, Stop, the question stays |
| Answer | Sentences, then the figures they use. If the check fails twice, only the figures |
| Limit reached, answers off | One line. Everything else keeps working |
| Reload | The file is gone, on purpose, and a line says so. Other pages of the app keep it |
| Back button | Closes the drawer or dialog |

## On a phone

Controls take two rows of 44 px. Tiles stand two by two, panels one below the other, rows are 44 px high. The chart by channel puts the name above its bar. Drawers and dialogs fill the screen. Wide tables scroll inside their box, with the first column fixed.
