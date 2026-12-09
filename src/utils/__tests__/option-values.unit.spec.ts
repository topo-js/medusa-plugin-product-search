import { toOptionValues } from "../option-values";

describe("toOptionValues", () => {
  it("flattens options into title:value entries", () => {
    expect(
      toOptionValues([
        { title: "Size", values: [{ value: "S" }, { value: "M" }] },
        { title: " Color ", values: [{ value: " Red " }] },
      ]),
    ).toEqual(["Size:S", "Size:M", "Color:Red"]);
  });

  it("skips options without a title and empty values, and removes duplicates", () => {
    expect(
      toOptionValues([
        { title: "", values: [{ value: "S" }] },
        { title: "Size", values: [{ value: "S" }, { value: "" }, null] },
        { title: "Size", values: [{ value: "S" }] },
        null,
      ]),
    ).toEqual(["Size:S"]);
  });

  it("returns an empty list without options", () => {
    expect(toOptionValues(null)).toEqual([]);
  });
});
