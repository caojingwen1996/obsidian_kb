# 投资文章标签输出规范

每篇文章独立返回一个对象。批量输入按原顺序返回对象数组。调用方提供的文档标识和来源定位按原值传回。缺失的可选值用 `null`，主题为空用 `[]`。分类依据以[投资文章打标签](../SKILL.md)为准。

- `taxonomy_version` 为 `investment-reading-v1`。同一规则版本的独立调用与批量调用共用该标识。
- `units` 按阅读顺序列出。每篇只使用一种粒度，整篇为一条 `whole`，分章时使用 `chapter:1`、`chapter:2` 等连续标识。`heading` 保留原章序与章名，整篇填“整篇”。跨篇引用时同时使用文档标识和单元标识。
- `main_module` 和 `related_module` 存研究模块代码，`main_type` 和 `secondary_type` 存内容性质代码。各维度主次互斥，关联和次要字段可空。`topics` 是去重的主题名称数组。
- `status` 取 `tagged`（已标注，主模块和主要性质必填）、`catalog_only`（仅目录，模块与性质均空）或 `needs_review`（待复核，`reason` 写明缺口，有歧义的字段留空）。完全缺少可读正文时返回空 `units` 和文章级 `error`，供调用方逐篇处理。
- 仅标签模式只返回定位、规则版本、标签和状态信息。需要导读时可为单元增补 `guide`。交付前按原文逐篇核对顺序、状态和证据。

例如，原文为“今天已把组合的股票仓位从六成减到四成。”，仅标签模式返回：

```json
{
  "taxonomy_version": "investment-reading-v1",
  "units": [
    {
      "unit_id": "whole",
      "heading": "整篇",
      "main_module": "L05",
      "related_module": null,
      "topics": ["仓位管理", "减仓"],
      "main_type": "T04",
      "secondary_type": null,
      "status": "tagged",
      "reason": null
    }
  ]
}
```
